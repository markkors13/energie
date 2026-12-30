"""Opties van de Energie-integratie (zonder HA, zodat het te testen is)."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date
import math
import re
from typing import Any

from .const import CONF_HOOFDZEKERING, CONF_WATER_HISTORIE, CONF_WATER_TARIEF


def water_tarief(opties: dict[str, Any]) -> float | None:
    """Het ingevulde watertarief in €/m³, of None als het niet (geldig) is ingevuld."""
    try:
        tarief = float(opties.get(CONF_WATER_TARIEF))  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return tarief if math.isfinite(tarief) and tarief >= 0 else None


_REGEL = re.compile(
    r"(\d{1,2})-(\d{1,2})-(\d{4}|\d{2})\s+(?:t/m\s+)?"
    r"(\d{1,2})-(\d{1,2})-(\d{4}|\d{2})\s+(\d+(?:[.,]\d+)?)\s*(?:m³|m3)?"
)


def _datum(dag: str, maand: str, jaar: str) -> date:
    return date(int(jaar) + (2000 if len(jaar) == 2 else 0), int(maand), int(dag))


def water_historie(tekst: str | None) -> list[dict[str, Any]]:
    """Periodes `van t/m m³`, oudste eerst; de einddatum telt mee.

    Een regel die dubbel voorkomt telt één keer. ValueError bij een onleesbare
    regel, een omgekeerde periode of periodes die elkaar overlappen.
    """
    periodes: set[tuple[date, date, float]] = set()
    for regel in (tekst or "").splitlines():
        if not (regel := regel.strip()):
            continue
        if not (m := _REGEL.fullmatch(regel)):
            raise ValueError(f"Onleesbare regel: {regel}")
        van, tot = _datum(*m.group(1, 2, 3)), _datum(*m.group(4, 5, 6))
        if tot < van:
            raise ValueError(f"Einddatum voor begindatum: {regel}")
        periodes.add((van, tot, float(m.group(7).replace(",", "."))))
    lijst = sorted(periodes)
    for (_, vorige_tot, _), (van, _, _) in zip(lijst, lijst[1:]):
        if van <= vorige_tot:
            raise ValueError("Periodes overlappen elkaar")
    return [{"van": van.isoformat(), "tot": tot.isoformat(), "m3": m3} for van, tot, m3 in lijst]


def bewaar(invoer: dict[str, Any], huidig: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Wat er van het optieformulier in entry.options komt; leeg tarief vervalt.

    `huidig`: de opties van nu als het tariefveld verborgen was; het tarief
    daaruit blijft dan bewaard.
    """
    opties: dict[str, Any] = {CONF_HOOFDZEKERING: int(invoer[CONF_HOOFDZEKERING])}
    if (tarief := water_tarief({**(huidig or {}), **invoer})) is not None:
        opties[CONF_WATER_TARIEF] = tarief
    if historie := (invoer.get(CONF_WATER_HISTORIE) or "").strip():
        opties[CONF_WATER_HISTORIE] = historie
    return opties
