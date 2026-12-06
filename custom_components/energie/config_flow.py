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

from .const import (
    CONF_HOOFDZEKERING,
    DOMAIN,
    ENTITEIT_VELDEN,
    STANDAARD_ENTITEITEN,
    STANDAARD_HOOFDZEKERING,
)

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
        velden[sleutel(rol)] = selector.EntitySelector(
            selector.EntitySelectorConfig(domain=domeinen)
        )
    return velden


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
    """Hoofdzekering en de momentwaarden."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        fouten: dict[str, str] = {}
        if user_input is not None:
            fouten = _controleer(self.hass, user_input)
            if not fouten:
                self.hass.config_entries.async_update_entry(
                    self.config_entry, data=_schoon(user_input)
                )
                return self.async_create_entry(
                    data={CONF_HOOFDZEKERING: int(user_input[CONF_HOOFDZEKERING])}
                )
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
            }
        )
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(
                schema, user_input or dict(self.config_entry.data)
            ),
            errors=fouten,
        )
