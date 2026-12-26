"""Forward Vercel requests to webapp/server/cloud.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "webapp/server"))

import cloud  # noqa: E402


# Vercel requires a local class definition to avoid unused_function.
class handler(cloud.handler):
    pass
