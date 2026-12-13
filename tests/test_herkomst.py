"""Verdeling van het verbruik per apparaat over eigen zon en net."""

from __future__ import annotations

import pytest

from custom_components.energie.herkomst import tel_op, verdeel

AF, TERUG, ZON = "afname", "terug", "zon"
AUTO, AUTO_ZON, WP, VW = "auto", "auto_zon", "wp", "vaatwasser"


def _verdeel(reeksen, auto_zon=True):
    return verdeel(
        reeksen, [AF], [TERUG], [ZON], [AUTO, WP, VW],
        auto=AUTO, auto_zon=AUTO_ZON if auto_zon else None,
    )


def test_naar_rato_per_interval():
    # Interval 0: 1 kWh zon, alles zelf gebruikt, 1 kWh afname → 50 % zon.
    # Interval 1: geen zon → alles net.
    uit = _verdeel({
        AF: {0: 1.0, 1: 2.0},
        ZON: {0: 1.0, 1: 0.0},
        WP: {0: 0.8, 1: 1.0},
        VW: {0: 0.2, 1: 0.0},
    }, auto_zon=False)
    assert uit[WP] == pytest.approx({"zon": 0.4, "totaal": 1.8})
    assert uit[VW] == pytest.approx({"zon": 0.1, "totaal": 0.2})
    assert uit["_huis"] == pytest.approx({"zon": 1.0, "totaal": 4.0})


def test_teruglevering_telt_niet_als_eigen_zon():
    # 3 kWh zon, 2 terug: 1 kWh eigen zon en geen afname → alles uit zon.
    uit = _verdeel({AF: {0: 0.0}, ZON: {0: 3.0}, TERUG: {0: 2.0}, WP: {0: 0.5}})
    assert uit[WP] == pytest.approx({"zon": 0.5, "totaal": 0.5})
    assert uit["_huis"] == pytest.approx({"zon": 1.0, "totaal": 1.0})


def test_laadplanner_bepaalt_zon_van_de_auto():
    # Huis 4 kWh, waarvan auto 3 (1 uit zon volgens de Laadplanner).
    # Eigen zon 2: na de auto blijft 1 over voor 1 kWh rest → rest 100 % zon.
    uit = _verdeel({
        AF: {0: 2.0}, ZON: {0: 2.0},
        AUTO: {0: 3.0}, AUTO_ZON: {0: 1.0}, WP: {0: 0.6},
    })
    assert uit[AUTO] == pytest.approx({"zon": 1.0, "totaal": 3.0})
    assert uit[WP] == pytest.approx({"zon": 0.6, "totaal": 0.6})


def test_auto_zonder_laadplannercijfers_naar_rato():
    # Interval zonder rij van de Laadplanner (bestond toen nog niet).
    uit = _verdeel({AF: {0: 2.0}, ZON: {0: 2.0}, AUTO: {0: 3.0}, AUTO_ZON: {}, WP: {0: 1.0}})
    assert uit[AUTO] == pytest.approx({"zon": 1.5, "totaal": 3.0})
    assert uit[WP] == pytest.approx({"zon": 0.5, "totaal": 1.0})


def test_laadplanner_nooit_meer_zon_dan_er_was():
    uit = _verdeel({AF: {0: 3.0}, ZON: {0: 0.5}, AUTO: {0: 3.0}, AUTO_ZON: {0: 2.0}})
    assert uit[AUTO]["zon"] == pytest.approx(0.5)


def test_apparaten_samen_meer_dan_huis_blijft_binnen_grenzen():
    # Meters lopen niet precies gelijk: aandeel nooit boven 100 %.
    uit = _verdeel({AF: {0: 0.0}, ZON: {0: 0.5}, WP: {0: 2.0}})
    assert uit[WP]["zon"] <= uit[WP]["totaal"]


def test_tel_op():
    a = {WP: {"zon": 1.0, "totaal": 2.0}}
    b = {WP: {"zon": 0.5, "totaal": 1.0}, VW: {"zon": 0.1, "totaal": 0.1}}
    assert tel_op(a, b) == {WP: {"zon": 1.5, "totaal": 3.0}, VW: {"zon": 0.1, "totaal": 0.1}}
