"""Tarieven uit de integratie Configuratie (zonder HA, zodat het te testen is).

`hass.data["configuratie"]` is een dict; ontbreekt die of heeft ze een andere
vorm, dan geldt de eigen instelling van Energie.
"""

from __future__ import annotations

import logging
from typing import Any

CONFIGURATIE = "configuratie"
VERSIE = 1

_LOGGER = logging.getLogger(__name__)


def paneel_tarieven(gegevens: Any, eigen_watertarief: float | None) -> dict[str, Any]:
    """Tarieven, vaste kosten en maandbedragen voor het paneel.

    `vaste_kosten` heeft per soort de bedragen per jaar met hun ingangsdatum;
    `per_jaar` None betekent dat ze voor die tijd niet bekend zijn. `vaste_prijzen` heeft per soort de prijs per
    kWh of m³; None is een dynamisch tarief of salderen.
    """
    if isinstance(gegevens, dict) and gegevens.get("versie") == VERSIE:
        try:
            return _lees(gegevens, eigen_watertarief)
        except (AttributeError, KeyError, TypeError):
            _LOGGER.warning("Tarieven van Configuratie onleesbaar; eigen instelling gebruikt")
    return {
        "configuratie": False,
        "water_tarieven": _eigen_water(eigen_watertarief),
        "vaste_kosten": {},
        "vaste_prijzen": {},
        "maandbedragen": {},
    }


def water_uit_configuratie(gegevens: Any) -> bool:
    """Of Configuratie het watertarief bepaalt; dan telt de eigen instelling niet."""
    return bool(paneel_tarieven(gegevens, None)["water_tarieven"])


def _eigen_water(tarief: float | None) -> list[dict[str, Any]]:
    return [] if tarief is None else [{"vanaf": None, "tarief": tarief}]


def _vaste_prijs(soort: str, tarief: dict[str, Any]) -> float | None:
    if tarief["wijze"] != "vast":
        return None
    if soort == "teruglevering":
        return round(tarief["vergoeding"] - tarief["kosten"], 6)
    return tarief["prijs"]


def _lees(gegevens: dict[str, Any], eigen_watertarief: float | None) -> dict[str, Any]:
    tarieven = gegevens["tarieven"]
    water = [{"vanaf": t["vanaf"], "tarief": t["prijs"]} for t in tarieven["water"]]
    return {
        "configuratie": True,
        "water_tarieven": water or _eigen_water(eigen_watertarief),
        "vaste_kosten": {
            soort: [{"vanaf": t["vanaf"], "per_jaar": t["vast_jaar"]} for t in tarieven[soort]]
            for soort in ("stroom", "gas", "water")
        },
        "vaste_prijzen": {
            soort: [{"vanaf": t["vanaf"], "prijs": _vaste_prijs(soort, t)} for t in tarieven[soort]]
            for soort in ("stroom", "teruglevering", "gas")
        },
        "maandbedragen": {
            contract: {"bedrag": m["bedrag"], "vanaf": m["vanaf"]}
            for contract, m in gegevens["maandbedragen"].items()
            if m
        },
    }
