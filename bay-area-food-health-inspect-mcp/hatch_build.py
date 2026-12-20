"""Copy the shared core (bayarea_health, kept in the skill folder) into regular wheels.

Editable installs skip this: dev-mode-dirs already puts the skill's scripts folder on
sys.path, so edits to the core are picked up without reinstalling. An sdist carries its own
copy of the core (see the sdist force-include in pyproject.toml), used when building from it.
"""

from pathlib import Path

from hatchling.builders.hooks.plugin.interface import BuildHookInterface

CORE = Path("..") / "skills" / "restaurant-health-inspection" / "scripts" / "bayarea_health"


class CustomBuildHook(BuildHookInterface):
    def initialize(self, version, build_data):
        if version == "editable":
            return
        bundled = Path(self.root) / "bayarea_health"  # building from an sdist
        core = bundled if (bundled / "service.py").exists() else (Path(self.root) / CORE).resolve()
        if not (core / "service.py").exists():
            raise FileNotFoundError(f"Shared core not found at {core}")
        build_data["force_include"][str(core)] = "bayarea_health"
