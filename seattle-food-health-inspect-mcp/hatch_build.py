"""Copy the shared packages into regular wheels, so an installed server needs nothing else.

Editable installs skip this: dev-mode-dirs already puts their folders on sys.path, so edits are
picked up without reinstalling. An sdist carries its own copies (see the sdist force-include in
pyproject.toml), used when building from it.
"""

from pathlib import Path

from hatchling.builders.hooks.plugin.interface import BuildHookInterface

SHARED = {
    "bayarea_health": "../skills/restaurant-health-inspection/scripts/bayarea_health",
    "food_health_mcp": "../mcp-common/food_health_mcp",
}


class CustomBuildHook(BuildHookInterface):
    def initialize(self, version, build_data):
        if version == "editable":
            return
        for name, source in SHARED.items():
            bundled = Path(self.root) / name  # building from an sdist
            folder = bundled if bundled.is_dir() else (Path(self.root) / source).resolve()
            if not (folder / "service.py").exists():
                raise FileNotFoundError(f"Shared package not found at {folder}")
            build_data["force_include"][str(folder)] = name
