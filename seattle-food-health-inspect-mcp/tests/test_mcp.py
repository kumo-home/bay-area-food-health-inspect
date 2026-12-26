import asyncio
import sys
from pathlib import Path

from mcp import Client, StdioServerParameters

from seattle_food_health_inspect_mcp.server import create_server

TOOLS = {
    "lookup_restaurant",
    "search_restaurants",
    "get_restaurant_health",
    "get_data_coverage",
    "list_recent_problem_inspections",
}


def test_tools_are_readonly_and_typed(service):
    async def run():
        async with Client(create_server(service)) as client:
            tools = {t.name: t for t in (await client.list_tools()).tools}
            assert set(tools) == TOOLS
            assert all(t.annotations.read_only_hint and t.output_schema for t in tools.values())
            found = await client.call_tool(
                "lookup_restaurant", {"name": "Example Kitchen", "city": "Seattle"}
            )
            assert found.structured_content["facilities"][0]["county"] == "king"

    asyncio.run(run())


def test_real_stdio_process_without_network(tmp_path):
    cache_path = tmp_path / "stdio.sqlite3"

    async def run():
        params = StdioServerParameters(
            command=sys.executable,
            args=["-m", "seattle_food_health_inspect_mcp"],
            cwd=Path(__file__).resolve().parents[1],
            env={"FOOD_HEALTH_INSPECT_CACHE_PATH": str(cache_path)},
        )
        async with Client(params) as client:
            assert {t.name for t in (await client.list_tools()).tools} == TOOLS
            bay = await client.call_tool("lookup_restaurant", {"name": "X", "city": "San Jose"})
            assert bay.structured_content["status"] == "unsupported_county"

    asyncio.run(run())
    assert not cache_path.exists()
