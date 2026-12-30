"""Config flow en options flow voor de Energie-integratie."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlowWithReload,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er, selector

from .configuratie import CONFIGURATIE, water_uit_configuratie
from .const import (
    APPARAATKLASSEN,
    CONF_HOOFDZEKERING,
    CONF_WATER_HISTORIE,
    CONF_WATER_TARIEF,
    DOMAIN,
    ENTITEIT_VELDEN,
    STANDAARD_ENTITEITEN,
    STANDAARD_HOOFDZEKERING,
)
from .opties import bewaar, water_historie

ROLLEN = {rol for rol, _, _ in ENTITEIT_VELDEN}


def _bestaat(hass: HomeAssistant, entity_id: str) -> bool:
    """Ook kort na een herstart, als de entiteit nog geen state heeft."""
    return (
        hass.states.get(entity_id) is not None
        or er.async_get(hass).async_get(entity_id) is not None
    )


def _entiteit_velden() -> dict[Any, Any]:
    """Zonder defaults: voorgestelde waarden, zodat een veld leeg te maken is."""
    velden: dict[Any, Any] = {}
    for rol, domeinen, verplicht in ENTITEIT_VELDEN:
        sleutel = vol.Required if verplicht else vol.Optional
        filter_ = selector.EntitySelectorConfig(domain=domeinen)
        if klasse := APPARAATKLASSEN.get(rol):
            filter_["device_class"] = klasse
        velden[sleutel(rol)] = selector.EntitySelector(filter_)
    return velden


def _tarief_veld() -> dict[Any, Any]:
    """Zonder default, zodat het tarief ook weer leeg te maken is."""
    return {
        vol.Optional(CONF_WATER_TARIEF): selector.NumberSelector(
            selector.NumberSelectorConfig(
                min=0, max=50, step="any", unit_of_measurement="€/m³",
                mode=selector.NumberSelectorMode.BOX,
            )
        )
    }


def _controleer(hass: HomeAssistant, invoer: dict[str, Any]) -> dict[str, str]:
    return {
        rol: "entiteit_onbekend"
        for rol, waarde in invoer.items()
        if rol in ROLLEN and waarde and not _bestaat(hass, waarde)
    }


def _standaard(hass: HomeAssistant) -> dict[str, Any]:
    return {
        rol: entity_id
        for rol, entity_id in STANDAARD_ENTITEITEN.items()
        if _bestaat(hass, entity_id)
    }


def _schoon(invoer: dict[str, Any]) -> dict[str, Any]:
    return {rol: waarde for rol, waarde in invoer.items() if rol in ROLLEN and waarde}


class EnergieConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        fouten: dict[str, str] = {}
        if user_input is not None:
            fouten = _controleer(self.hass, user_input)
            if not fouten:
                return self.async_create_entry(title="Energie", data=_schoon(user_input))
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(
                vol.Schema(_entiteit_velden()), user_input or _standaard(self.hass)
            ),
            errors=fouten,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> EnergieOptionsFlow:
        return EnergieOptionsFlow()


class EnergieOptionsFlow(OptionsFlowWithReload):
    """Hoofdzekering, de gekoppelde sensoren en het watertarief."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        fouten: dict[str, str] = {}
        verborgen = water_uit_configuratie(self.hass.data.get(CONFIGURATIE))
        if user_input is not None:
            fouten = _controleer(self.hass, user_input)
            try:
                water_historie(user_input.get(CONF_WATER_HISTORIE))
            except ValueError:
                fouten[CONF_WATER_HISTORIE] = "historie_ongeldig"
            if not fouten:
                self.hass.config_entries.async_update_entry(
                    self.config_entry, data=_schoon(user_input)
                )
                return self.async_create_entry(data=bewaar(user_input, self.config_entry.options if verborgen else {}))
        schema = vol.Schema(
            {
                vol.Required(
                    CONF_HOOFDZEKERING,
                    default=self.config_entry.options.get(CONF_HOOFDZEKERING, STANDAARD_HOOFDZEKERING),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=10, max=80, step=1, unit_of_measurement="A",
                        mode=selector.NumberSelectorMode.BOX,
                    )
                ),
                **_entiteit_velden(),
                # Bepaalt Configuratie het tarief, dan heeft dit veld geen effect.
                **({} if verborgen else _tarief_veld()),
                vol.Optional(CONF_WATER_HISTORIE): selector.TextSelector(
                    selector.TextSelectorConfig(multiline=True)
                ),
            }
        )
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(
                schema, user_input or {**self.config_entry.data, **self.config_entry.options}
            ),
            errors=fouten,
        )
