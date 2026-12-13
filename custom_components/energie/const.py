"""Constanten voor de Energie-integratie."""

from __future__ import annotations

DOMAIN = "energie"

# Momentwaarden; de energiebronnen, apparaten en prijzen komen uit de
# energie-instellingen van Home Assistant zelf.
ENTITEIT_VELDEN: list[tuple[str, list[str], bool]] = [
    ("net_vermogen", ["sensor"], False),
    ("zon_vermogen", ["sensor"], False),
    ("thuisverbruik", ["sensor"], False),
    *((f"fase_vermogen_{n}", ["sensor"], False) for n in (1, 2, 3)),
    *((f"fase_stroom_{n}", ["sensor"], False) for n in (1, 2, 3)),
    # Teller van de Laadplanner: het deel van de laadenergie uit zonneoverschot.
    ("laadenergie_zon", ["sensor"], False),
]

# Standaardwaarden, gecontroleerd in Home Assistant op 2026-12-06.
STANDAARD_ENTITEITEN: dict[str, str] = {
    "net_vermogen": "sensor.p1_meter_power",
    "zon_vermogen": "sensor.solaredge_i1_ac_power",
    "thuisverbruik": "sensor.thuisverbruik",
    "fase_vermogen_1": "sensor.p1_meter_power_phase_1",
    "fase_vermogen_2": "sensor.p1_meter_power_phase_2",
    "fase_vermogen_3": "sensor.p1_meter_power_phase_3",
    "fase_stroom_1": "sensor.electricity_meter_current_phase_l1",
    "fase_stroom_2": "sensor.electricity_meter_current_phase_l2",
    "fase_stroom_3": "sensor.electricity_meter_current_phase_l3",
    "laadenergie_zon": "sensor.laadplanner_laadenergie_zon",
}

# Opties.
CONF_HOOFDZEKERING = "hoofdzekering_a"
STANDAARD_HOOFDZEKERING = 25

# Paneel.
PANEEL_URL = "energie"
PANEEL_COMPONENT = "energie-panel"
PANEEL_STATISCH = "/energie_static"
