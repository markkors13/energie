"""Opties: hoofdzekering, watertarief en de velden in de vertalingen."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from custom_components.energie.configuratie import water_uit_configuratie
from custom_components.energie.const import APPARAATKLASSEN, ENTITEIT_VELDEN, STANDAARD_ENTITEITEN
from custom_components.energie.opties import bewaar, water_historie, water_tarief

MAP = Path(__file__).resolve().parents[1] / "custom_components" / "energie"
ROLLEN = {rol for rol, _, _ in ENTITEIT_VELDEN}


def test_bestaande_opties_zonder_water():
    assert water_tarief({"hoofdzekering_a": 25}) is None
    assert bewaar({"hoofdzekering_a": 25.0}) == {"hoofdzekering_a": 25}


def test_tarief_wordt_bewaard():
    opties = bewaar({"hoofdzekering_a": 25, "water_tarief": 1.485, "net_vermogen": "sensor.p1"})
    assert opties == {"hoofdzekering_a": 25, "water_tarief": 1.485}
    assert water_tarief(opties) == 1.485


def test_verborgen_tarief_blijft_bewaard():
    huidig = {"hoofdzekering_a": 25, "water_tarief": 1.981, "water_historie": "oud"}
    assert bewaar({"hoofdzekering_a": 35}, huidig) == {"hoofdzekering_a": 35, "water_tarief": 1.981}
    assert bewaar({"hoofdzekering_a": 35}) == {"hoofdzekering_a": 35}


def test_tariefveld_alleen_verborgen_als_configuratie_het_bepaalt():
    def gegevens(water):
        return {"versie": 1, "tarieven": {"stroom": [], "teruglevering": [], "gas": [], "water": water}, "maandbedragen": {}}

    assert water_uit_configuratie(gegevens([{"vanaf": None, "wijze": "vast", "prijs": 1.9, "vast_jaar": None}]))
    assert not water_uit_configuratie(gegevens([]))
    assert not water_uit_configuratie(None)
    assert not water_uit_configuratie({"versie": 99})


def test_tarief_nul_is_ingevuld():
    assert water_tarief(bewaar({"hoofdzekering_a": 25, "water_tarief": 0})) == 0.0


@pytest.mark.parametrize("waarde", [None, "", "abc", -1, float("nan"), float("inf")])
def test_ongeldig_of_leeg_tarief_vervalt(waarde):
    assert bewaar({"hoofdzekering_a": 25, "water_tarief": waarde}) == {"hoofdzekering_a": 25}


def test_historie_gesorteerd_en_dubbele_regel_een_keer():
    tekst = "01-01-24 30-06-24 60 m³\n\n01-07-2023 t/m 31-12-2023  40,5\n01-01-2024 30-06-2024 60\n"
    assert water_historie(tekst) == [
        {"van": "2023-07-01", "tot": "2023-12-31", "m3": 40.5},
        {"van": "2024-01-01", "tot": "2024-06-30", "m3": 60.0},
    ]
    opties = bewaar({"hoofdzekering_a": 25, "water_historie": tekst})
    assert water_historie(opties["water_historie"]) == water_historie(tekst)


@pytest.mark.parametrize("leeg", [None, "", " \n"])
def test_historie_leeg(leeg):
    assert water_historie(leeg) == []
    assert bewaar({"hoofdzekering_a": 25, "water_historie": leeg}) == {"hoofdzekering_a": 25}


@pytest.mark.parametrize("tekst", [
    "53",
    "31-02-2024 31-12-2024 10",
    "31-12-2024 01-01-2024 10",
    "01-01-2024 30-06-2024 60\n30-06-2024 31-12-2024 50",
    "01-01-2024 30-06-2024 60\n01-01-2024 30-06-2024 61",
])
def test_historie_ongeldig(tekst):
    with pytest.raises(ValueError):
        water_historie(tekst)


def test_water_optioneel_en_zonder_standaard():
    velden = {rol: verplicht for rol, _, verplicht in ENTITEIT_VELDEN}
    for rol in ("water_totaal", "water_doorstroming"):
        assert velden[rol] is False
        assert rol not in STANDAARD_ENTITEITEN
    assert set(APPARAATKLASSEN) <= ROLLEN


@pytest.mark.parametrize("bestand", ["strings.json", "translations/en.json", "translations/nl.json"])
def test_elk_veld_heeft_een_label(bestand):
    tekst = json.loads((MAP / bestand).read_text(encoding="utf-8"))
    assert set(tekst["config"]["step"]["user"]["data"]) == ROLLEN
    assert set(tekst["options"]["step"]["init"]["data"]) == ROLLEN | {"hoofdzekering_a", "water_tarief", "water_historie"}
