"""Command line showing the same outputs as the MCP tools."""

from food_health_mcp.cli import run

from .region import REGION


def main() -> None:
    run(REGION)


if __name__ == "__main__":
    main()
