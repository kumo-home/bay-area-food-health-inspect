"""Which counties this server answers for."""

from food_health_mcp.service import Region

REGION = Region(
    key="seattle",
    app="seattle-food-health-inspect-mcp",
    title="Seattle area",
    other="A Bay Area county: covered by the separate bay-area-food-health-inspect-mcp server.",
)
