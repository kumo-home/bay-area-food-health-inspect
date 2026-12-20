import asyncio
import sys
from pathlib import Path

from mcp import Client, StdioServerParameters

from bay_area_food_health_inspect_mcp.server import create_server

TOOLS = {
    "lookup_restaurant",
    "search_restaurants",
    "get_restaurant_health",
    "get_data_coverage",
    "list_recent_problem_inspections",
}


def test_mcp_publishes_readonly_typed_tools_and_structured_results(backend):
    service, source = backend

    async def run():
        async with Client(create_server(service)) as client:
            listed = await client.list_tools()
            tools = {tool.name: tool for tool in listed.tools}
            assert set(tools) == TOOLS
            assert all(tool.annotations.read_only_hint for tool in tools.values())
            assert all(tool.output_schema is not None for tool in tools.values())
            search = await client.call_tool(
                "search_restaurants", {"query": "EXAMPLE", "city": "Santa Clara"}
            )
            assert not search.is_error
            candidate = search.structured_content["candidates"][0]
            assert candidate["restaurant_id"] == "scc:PR100"
            report = await client.call_tool(
                "get_restaurant_health", {"restaurant_id": candidate["restaurant_id"]}
            )
            assert report.structured_content["inspections"][1]["critical_violation_count"] == 1
            # county-specific fields pass through the typed output
            assert report.structured_content["inspections"][1]["placard_code"] == "R"
            lookup = await client.call_tool(
                "lookup_restaurant", {"name": "EXAMPLE", "city": "Santa Clara"}
            )
            facility = lookup.structured_content["facilities"][0]
            assert facility["source_links"][0]["kind"] == "official_pdf"
            calls_before = len(source.calls)
            invalid = await client.call_tool("search_restaurants", {"query": "EXAMPLE", "limit": 0})
            assert invalid.is_error
            assert len(source.calls) == calls_before

    asyncio.run(run())


def test_real_stdio_process_discovers_tools_without_network_or_private_data(tmp_path):
    project = Path(__file__).resolve().parents[1]
    cache_path = tmp_path / "stdio.sqlite3"

    async def run():
        params = StdioServerParameters(
            command=sys.executable,
            args=["-m", "bay_area_food_health_inspect_mcp"],
            cwd=project,
            env={"FOOD_HEALTH_INSPECT_CACHE_PATH": str(cache_path)},
        )
        async with Client(params) as client:
            assert {t.name for t in (await client.list_tools()).tools} == TOOLS
            unsupported = await client.call_tool(
                "search_restaurants", {"query": "EXAMPLE", "jurisdiction": "napa"}
            )
            assert unsupported.structured_content["status"] == "unsupported_county"
            berkeley = await client.call_tool(
                "lookup_restaurant", {"name": "EXAMPLE", "city": "Berkeley"}
            )
            assert berkeley.structured_content["status"] == "unsupported_county"
            invalid = await client.call_tool("get_restaurant_health", {"restaurant_id": "invalid"})
            assert invalid.structured_content["status"] == "invalid_argument"

    asyncio.run(run())
    assert not cache_path.exists()
