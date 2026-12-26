"""Which counties this server answers for."""

from food_health_mcp.service import Region

REGION = Region(
    key="bay_area",
    app="bay-area-food-health-inspect-mcp",
    title="Bay Area",
    other="A Seattle-area county: covered by the separate seattle-food-health-inspect-mcp server.",
)
