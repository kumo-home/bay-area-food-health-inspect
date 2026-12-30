"""Copy the shared packages into regular wheels, so an installed server needs nothing else.

Editable installs skip this: dev-mode-dirs already puts their folders on sys.path, so edits are
picked up without reinstalling. An sdist carries its own copies (see the sdist force-include in
pyproject.toml), used when building from it.

The project page on PyPI shows README.md outside the repository, so its relative links and
pictures are pointed at GitHub.
"""

import re
from pathlib import Path
from posixpath import normpath

from hatchling.builders.hooks.plugin.interface import BuildHookInterface
from hatchling.metadata.plugin.interface import MetadataHookInterface

SHARED = {
    "bayarea_health": "../skills/restaurant-health-inspection/scripts/bayarea_health",
    "food_health_mcp": "../mcp-common/food_health_mcp",
}
REPO = "kumo-home/bay-area-food-health-inspect"


def absolute_links(text, folder):
    """Leave web addresses and links within the page alone."""

    def pointed_at(site):
        return lambda m: f"{m[1]}{site}/{normpath(f'{folder}/{m[2]}')}"

    pages = f"https://github.com/{REPO}/blob/main"
    pictures = f"https://raw.githubusercontent.com/{REPO}/main"
    text = re.sub(r"(\]\()(?!https?:|#)([^)#\s]+)", pointed_at(pages), text)
    return re.sub(r'((?:src|srcset)=")(?!https?:)([^"]+)', pointed_at(pictures), text)


class CustomMetadataHook(MetadataHookInterface):
    def update(self, metadata):
        text = (Path(self.root) / "README.md").read_text(encoding="utf-8")
        metadata["readme"] = {
            "content-type": "text/markdown",
            "text": absolute_links(text, metadata["name"]),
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
