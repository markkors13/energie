import pytest

from custom_components.energie.configuratie import paneel_tarieven


def _gegevens():
    return {
        "versie": 1,
        "tarieven": {
            "stroom": [
                {"vanaf": None, "wijze": "dynamisch", "vast_jaar": None},
                {"vanaf": "2027-01-01", "wijze": "vast", "prijs": 0.25, "vast_jaar": -60.0},
            ],
            "teruglevering": [
                {"vanaf": None, "wijze": "salderen"},
                {"vanaf": "2027-01-01", "wijze": "vast", "vergoeding": 0.063, "kosten": 0.036},
            ],
            "gas": [],
            "water": [{"vanaf": "2027-01-01", "wijze": "vast", "prijs": 2.0, "vast_jaar": 58.0}],
        },
        "maandbedragen": {"energie": {"bedrag": 150.0, "vanaf": "2027-01-01"}, "water": None},
    }


def test_uit_configuratie():
    r = paneel_tarieven(_gegevens(), 1.5)
    assert r["configuratie"] is True
    assert r["water_tarieven"] == [{"vanaf": "2027-01-01", "tarief": 2.0}]
    assert r["vaste_kosten"]["stroom"] == [
        {"vanaf": None, "per_jaar": None},
        {"vanaf": "2027-01-01", "per_jaar": -60.0},
    ]
    assert r["vaste_prijzen"] == {
        "stroom": [{"vanaf": None, "prijs": None}, {"vanaf": "2027-01-01", "prijs": 0.25}],
        "teruglevering": [{"vanaf": None, "prijs": None}, {"vanaf": "2027-01-01", "prijs": 0.027}],
        "gas": [],
    }
    assert r["maandbedragen"] == {"energie": {"bedrag": 150.0, "vanaf": "2027-01-01"}}


def test_zonder_watertarief_in_configuratie_geldt_het_eigen_tarief():
    g = _gegevens()
    g["tarieven"]["water"] = []
    assert paneel_tarieven(g, 1.5)["water_tarieven"] == [{"vanaf": None, "tarief": 1.5}]


@pytest.mark.parametrize("gegevens", [None, {}, {"versie": 2}, {"versie": 1}, {"versie": 1, "tarieven": None}, "x"])
def test_terugval_op_eigen_instelling(gegevens):
    r = paneel_tarieven(gegevens, 1.5)
    assert r == {
        "configuratie": False,
        "water_tarieven": [{"vanaf": None, "tarief": 1.5}],
        "vaste_kosten": {},
        "vaste_prijzen": {},
        "maandbedragen": {},
    }
    assert paneel_tarieven(gegevens, None)["water_tarieven"] == []
