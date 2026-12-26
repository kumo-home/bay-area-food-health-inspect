"""Runtime settings. Importing this module never creates files or reads private data."""

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    cache_path: Path
    cache_ttl_seconds: float = 3600
    max_stale_seconds: float = 604800
    timeout_seconds: float = 15

    def __post_init__(self) -> None:
        import math

        for name in ("cache_ttl_seconds", "max_stale_seconds", "timeout_seconds"):
            value = getattr(self, name)
            if not math.isfinite(value) or value < 0:
                raise ValueError(f"{name} must be finite and nonnegative")
        if self.timeout_seconds == 0:
            raise ValueError("timeout_seconds must be positive")
        if self.max_stale_seconds < self.cache_ttl_seconds:
            raise ValueError("max_stale_seconds must be at least cache_ttl_seconds")

    def core_settings(self):
        """The same values as the shared core's Settings object (bayarea_health.common)."""
        from bayarea_health.common import Settings as CoreSettings

        core = CoreSettings()
        core.cache_path = self.cache_path
        core.cache_ttl = self.cache_ttl_seconds
        core.max_stale = self.max_stale_seconds
        core.timeout = self.timeout_seconds
        return core

    @classmethod
    def from_env(cls, app: str) -> "Settings":
        """`app` is the server's package name; each server keeps its own cache by default."""
        default_cache = Path.home() / ".cache" / app / "cache.sqlite3"
        return cls(
            cache_path=Path(
                os.environ.get("FOOD_HEALTH_INSPECT_CACHE_PATH", default_cache)
            ).expanduser(),
            cache_ttl_seconds=float(
                os.environ.get("FOOD_HEALTH_INSPECT_CACHE_TTL_SECONDS", "3600")
            ),
            max_stale_seconds=float(
                os.environ.get("FOOD_HEALTH_INSPECT_MAX_STALE_SECONDS", "604800")
            ),
            timeout_seconds=float(os.environ.get("FOOD_HEALTH_INSPECT_TIMEOUT_SECONDS", "15")),
        )
