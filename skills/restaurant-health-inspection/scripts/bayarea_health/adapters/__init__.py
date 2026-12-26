"""County adapter registry. To add a county: write bayarea_health/adapters/<county>.py
exposing an `Adapter` class (county, id_prefix, display_name, cities, search, health,
coverage), then list the module here and add references/counties/<county>.md."""

from __future__ import annotations

import importlib

REGIONS = {
    "bay_area": ["santa_clara", "alameda", "san_francisco", "san_mateo", "marin", "contra_costa"],
    "seattle": ["king", "snohomish", "pierce", "kitsap"],
}

# Counties we know about but cannot query yet, with where a person can look.
UNSUPPORTED = {
    "berkeley": "City of Berkeley Environmental Health, (510) 981-5310 (not in Alameda County data)",
    "napa": "Napa County Environmental Health (not supported here; no public feed wired up)",
    "sonoma": "Sonoma County Environmental Health (not supported here)",
    "santa_cruz": "Santa Cruz County Environmental Health (not supported here)",
    "solano": "Solano County Environmental Health (not supported here)",
}

# Cities outside the supported counties that come up often, so they are answered as
# "not supported" instead of "unknown city" (which invites guessing another county).
UNSUPPORTED_CITIES = {
    "berkeley": {"BERKELEY"},
    "napa": {"NAPA", "YOUNTVILLE", "ST HELENA", "SAINT HELENA", "CALISTOGA", "AMERICAN CANYON"},
    "sonoma": {"SANTA ROSA", "PETALUMA", "SONOMA", "HEALDSBURG", "ROHNERT PARK", "SEBASTOPOL"},
    "santa_cruz": {"SANTA CRUZ", "CAPITOLA", "SCOTTS VALLEY", "WATSONVILLE", "APTOS", "SOQUEL"},
    "solano": {"VALLEJO", "FAIRFIELD", "BENICIA", "VACAVILLE"},
}


def load_all(modules: list[str]) -> dict:
    adapters = {}
    for name in modules:
        module = importlib.import_module(f".{name}", __name__)
        adapters[module.Adapter.county] = module.Adapter
    return adapters
