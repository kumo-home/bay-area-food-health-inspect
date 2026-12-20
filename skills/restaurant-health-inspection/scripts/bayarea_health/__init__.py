"""Bay Area restaurant health inspections: county adapters + one query API.

Shared by the Claude skill (scripts/health_lookup.py, a thin CLI) and the MCP server
(bay-area-food-health-inspect-mcp, which packages this directory). Standard library only
(Python 3.9+); importing it creates no files and reads no personal data.

    from bayarea_health import service
    service.lookup_place("Din Tai Fung", city="Santa Clara")
    service.health("scc:PR0300002", history=5)
"""

__version__ = "0.2.0"
