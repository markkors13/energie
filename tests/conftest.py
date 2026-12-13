"""Laat de pure modules testen zonder dat `__init__.py` (Home Assistant) draait."""

from __future__ import annotations

from pathlib import Path
import sys
import types

ROOT = Path(__file__).resolve().parents[1]


def _pakket(naam: str, pad: Path) -> None:
    if naam in sys.modules:
        return
    module = types.ModuleType(naam)
    module.__path__ = [str(pad)]
    sys.modules[naam] = module


_pakket("custom_components", ROOT / "custom_components")
_pakket("custom_components.energie", ROOT / "custom_components" / "energie")
