"""Energie: stroom, gas en water bijna realtime, als alternatief voor het energiedashboard.

Alleen een paneel: bronnen, apparaten en prijzen komen uit de
energie-instellingen van Home Assistant; de integratie zelf schrijft niets.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
import hashlib
import inspect
import math
from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration
from homeassistant.util import dt as dt_util

from .const import (
    CONF_HOOFDZEKERING,
    CONF_WATER_HISTORIE,
    DOMAIN,
    PANEEL_COMPONENT,
    PANEEL_STATISCH,
    PANEEL_URL,
    STANDAARD_ENTITEITEN,
    STANDAARD_HOOFDZEKERING,
)
from .herkomst import tel_op, verdeel
from .opties import water_historie, water_tarief
from .configuratie import CONFIGURATIE, paneel_tarieven

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

FRONTEND_MAP = Path(__file__).parent / "frontend"
PANEEL_BESTAND = "energie-panel.js"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    websocket_api.async_register_command(hass, ws_data)
    websocket_api.async_register_command(hass, ws_herkomst)
    # Een statisch pad kan maar één keer per HA-run geregistreerd worden.
    await hass.http.async_register_static_paths(
        [StaticPathConfig(PANEEL_STATISCH, str(FRONTEND_MAP), cache_headers=False)]
    )
    return True


# Rollen die later zijn bijgekomen: zolang ze nooit zijn ingesteld, de
# standaardentiteit als die bestaat.
NIEUWE_ROLLEN = ("laadenergie_zon",)


def paneel_data(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    entiteiten = dict(entry.data)
    for rol in NIEUWE_ROLLEN:
        standaard = STANDAARD_ENTITEITEN[rol]
        if rol not in entiteiten and hass.states.get(standaard) is not None:
            entiteiten[rol] = standaard
    return {
        "entiteiten": entiteiten,
        "hoofdzekering_a": entry.options.get(CONF_HOOFDZEKERING, STANDAARD_HOOFDZEKERING),
        **paneel_tarieven(hass.data.get(CONFIGURATIE), water_tarief(dict(entry.options))),
        # Bij het opslaan gecontroleerd, zie config_flow.
        "water_historie": water_historie(entry.options.get(CONF_WATER_HISTORIE)),
    }


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/data"})
@callback
def ws_data(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if not entries:
        connection.send_error(msg["id"], "niet_geladen", "De Energie-integratie is niet geladen")
        return
    connection.send_result(msg["id"], paneel_data(hass, entries[0]))


# Het uurdeel verandert maar eens per uur: bewaren tot het volgende uur.
_UUR_CACHE: dict[tuple, dict[str, dict[str, float]]] = {}
_UUR_CACHE_MAX = 8


async def _statistieken(
    hass: HomeAssistant, ids: set[str], begin: datetime, eind: datetime, periode: str
) -> dict[str, dict[float, float]]:
    from homeassistant.components.recorder import get_instance
    from homeassistant.components.recorder.statistics import statistics_during_period

    if begin >= eind or not ids:
        return {}
    ruw = await get_instance(hass).async_add_executor_job(
        statistics_during_period, hass, begin, eind, ids, periode, {"energy": "kWh"}, {"change"}
    )
    return {
        sid: {float(rij["start"]): float(rij.get("change") or 0.0) for rij in rijen}
        for sid, rijen in ruw.items()
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/herkomst",
        vol.Required("start_time"): str,
        vol.Required("end_time"): str,
        vol.Required("afname"): [str],
        vol.Optional("terug", default=[]): [str],
        vol.Required("zon"): [str],
        vol.Required("apparaten"): [str],
        vol.Optional("auto"): vol.Any(str, None),
        vol.Optional("auto_zon"): vol.Any(str, None),
    }
)
@websocket_api.async_response
async def ws_herkomst(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Per apparaat het deel uit eigen zon over een periode (zie herkomst.py).

    Per vijf minuten waar de recorder die nog heeft (de bewaartermijn van de
    states), daarvoor per uur.
    """
    from homeassistant.components.recorder import get_instance

    begin = dt_util.parse_datetime(msg["start_time"])
    eind = dt_util.parse_datetime(msg["end_time"])
    if begin is None or eind is None:
        connection.send_error(msg["id"], "ongeldig", "Ongeldige start- of eindtijd")
        return
    begin, eind = dt_util.as_utc(begin), dt_util.as_utc(eind)
    eind = max(begin, eind)
    auto = msg.get("auto") or None
    auto_zon = msg.get("auto_zon") or None
    if auto not in msg["apparaten"] or not auto_zon:
        auto = auto_zon = None
    argumenten = (msg["afname"], msg["terug"], msg["zon"], msg["apparaten"], auto, auto_zon)
    ids = {*msg["afname"], *msg["terug"], *msg["zon"], *msg["apparaten"], *([auto_zon] if auto_zon else [])}

    bewaar_dagen = getattr(get_instance(hass), "keep_days", 10)
    grens = dt_util.utcnow() - timedelta(days=max(1, bewaar_dagen - 1))
    grens = datetime.fromtimestamp(math.floor(grens.timestamp() / 3600) * 3600, UTC)
    grens = min(max(begin, grens), eind)

    sleutel = (*(tuple(lijst) for lijst in argumenten[:4]), auto, auto_zon, begin, grens)
    uren = _UUR_CACHE.get(sleutel)
    if uren is None:
        uren = verdeel(await _statistieken(hass, ids, begin, grens, "hour"), *argumenten)
        if len(_UUR_CACHE) >= _UUR_CACHE_MAX:
            _UUR_CACHE.pop(next(iter(_UUR_CACHE)))
        _UUR_CACHE[sleutel] = uren
    vijf = verdeel(await _statistieken(hass, ids, grens, eind, "5minute"), *argumenten)
    resultaat = tel_op(uren, vijf)
    leeg = {"zon": 0.0, "totaal": 0.0}
    connection.send_result(
        msg["id"],
        {
            "apparaten": {a: resultaat.get(a, leeg) for a in msg["apparaten"]},
            "huis": resultaat.get("_huis", leeg),
            "tot": eind.isoformat(),
        },
    )


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    versie = (await async_get_integration(hass, DOMAIN)).version
    # Hash van het bestand in de URL: na elke wijziging laden browser en
    # Companion-app het nieuwe paneel, ook zonder ander versienummer.
    inhoud = await hass.async_add_executor_job((FRONTEND_MAP / PANEEL_BESTAND).read_bytes)
    versie = f"{versie}-{hashlib.sha256(inhoud).hexdigest()[:10]}"
    extra = {}
    if "handle_safe_area" in inspect.signature(panel_custom.async_register_panel).parameters:
        extra["handle_safe_area"] = True
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEEL_URL,
        webcomponent_name=PANEEL_COMPONENT,
        sidebar_title="Energie",
        sidebar_icon="mdi:lightning-bolt-circle",
        module_url=f"{PANEEL_STATISCH}/{PANEEL_BESTAND}?v={versie}",
        require_admin=False,
        **extra,
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    frontend.async_remove_panel(hass, PANEEL_URL, warn_if_unknown=False)
    return True
