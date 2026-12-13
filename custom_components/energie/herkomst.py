"""Herkomst van het verbruik per apparaat: eigen zon of net.

Per interval (vijf minuten of een uur, uit de statistieken):

- eigen zon = opwek − teruglevering, huisverbruik = afname + eigen zon;
- de laadpaal krijgt, als de Laadplanner meetelt, het zon-deel dat die zelf
  telde (alleen het overschot na het huis, gemeten op P1-resolutie);
- de andere apparaten delen naar rato in de eigen zon die daarna overblijft:
  zon-deel = verbruik × (eigen zon − zon naar de auto) / (huisverbruik − auto).

Zonder Laadplanner-cijfers in een interval telt de auto daar gewoon naar rato
mee. Alleen rekenwerk, zonder Home Assistant, zodat het los te testen is.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

# Reeks: tijdstip (begin van het interval) → toename in kWh.
Reeks = Mapping[float, float]

KLEIN = 1e-6


def _som(reeksen: Mapping[str, Reeks], ids: Iterable[str], t: float) -> float:
    return sum(max(0.0, reeksen.get(i, {}).get(t) or 0.0) for i in ids)


def verdeel(
    reeksen: Mapping[str, Reeks],
    afname: list[str],
    terug: list[str],
    zon: list[str],
    apparaten: list[str],
    auto: str | None = None,
    auto_zon: str | None = None,
) -> dict[str, dict[str, float]]:
    """Per apparaat {"zon", "totaal"} in kWh, plus "_huis" met {"zon", "totaal"}.

    `auto` is het apparaat van de laadpaal (een van `apparaten`), `auto_zon`
    de teller van de Laadplanner met de zonne-energie naar de auto.
    """
    tijden: set[float] = set()
    for i in (*afname, *zon):
        tijden.update(reeksen.get(i, {}).keys())
    uit = {a: {"zon": 0.0, "totaal": 0.0} for a in apparaten}
    huis = {"zon": 0.0, "totaal": 0.0}
    auto_reeks = reeksen.get(auto_zon, {}) if auto and auto_zon else {}
    for t in sorted(tijden):
        zelf = max(0.0, _som(reeksen, zon, t) - _som(reeksen, terug, t))
        verbruik = _som(reeksen, afname, t) + zelf
        huis["zon"] += zelf
        huis["totaal"] += verbruik
        verbruik_auto = 0.0
        zon_auto = 0.0
        if auto in uit and t in auto_reeks:
            verbruik_auto = max(0.0, reeksen.get(auto, {}).get(t) or 0.0)
            zon_auto = min(verbruik_auto, max(0.0, auto_reeks.get(t) or 0.0), zelf)
            uit[auto]["zon"] += zon_auto
            uit[auto]["totaal"] += verbruik_auto
        rest = verbruik - verbruik_auto
        aandeel = 0.0 if rest <= KLEIN else min(1.0, max(0.0, (zelf - zon_auto) / rest))
        for a in apparaten:
            if a == auto and t in auto_reeks:
                continue
            v = max(0.0, reeksen.get(a, {}).get(t) or 0.0)
            uit[a]["zon"] += v * aandeel
            uit[a]["totaal"] += v
    uit["_huis"] = huis
    return uit


def tel_op(*delen: Mapping[str, Mapping[str, float]]) -> dict[str, dict[str, float]]:
    """Uitkomsten van aaneengesloten stukken (uur en vijf minuten) optellen."""
    uit: dict[str, dict[str, float]] = {}
    for deel in delen:
        for sleutel, waarden in deel.items():
            doel = uit.setdefault(sleutel, {"zon": 0.0, "totaal": 0.0})
            doel["zon"] += waarden.get("zon", 0.0)
            doel["totaal"] += waarden.get("totaal", 0.0)
    return uit
