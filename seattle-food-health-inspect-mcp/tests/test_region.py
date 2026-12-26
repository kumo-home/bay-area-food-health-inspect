"""This server answers for the four Seattle-area counties and nothing else."""

import pytest

SEATTLE = ["king", "snohomish", "pierce", "kitsap"]


def searched(service):
    return [c for c, a in service.instances.items() if a.searched]


def test_only_the_four_counties_are_loaded(service):
    assert list(service.instances) == SEATTLE
    coverage = service.get_data_coverage()
    assert list(coverage.counties) == coverage.supported_counties == SEATTLE


def test_a_name_alone_searches_all_four(service):
    result = service.lookup_restaurant("Example Kitchen")
    assert result.status == "ok"
    assert searched(service) == SEATTLE
    assert {f.county for f in result.facilities} == set(SEATTLE)


@pytest.mark.parametrize(
    ("city", "counties"),
    [("Tacoma", ["pierce"]), ("Everett, WA", ["snohomish"]), ("Bothell", ["king", "snohomish"])],
)
def test_city_picks_the_county_and_border_towns_ask_both(service, city, counties):
    service.lookup_restaurant("Example Kitchen", city=city)
    assert searched(service) == counties


@pytest.mark.parametrize(
    "where", [{"city": "San Jose"}, {"county": "santa_clara"}, {"address": "1 A St, Fremont, CA"}]
)
def test_bay_area_places_point_to_the_other_server(service, where):
    result = service.lookup_restaurant("Example Kitchen", **where)
    assert result.status == "unsupported_county"
    assert "bay-area-food-health-inspect-mcp" in result.where_to_look
    assert searched(service) == []


def test_bay_area_id_coverage_and_list_are_refused(service):
    assert service.get_restaurant_health("scc:PR100").status == "unsupported_county"
    assert service.get_data_coverage("marin").status == "unsupported_county"
    assert service.list_recent_problem_inspections("king,marin").status == "unsupported_county"
    assert service.list_recent_problem_inspections(city="Oakland").status == "unsupported_county"


def test_points_and_result_survive_the_typed_output(service):
    visit = service.get_restaurant_health("king:X1").model_dump()["inspections"][0]
    assert (visit["result"], visit["score"], visit["penalty_points"]) == (
        "unsatisfactory",
        None,
        25,
    )


def test_recent_covers_king_and_says_so(service):
    result = service.list_recent_problem_inspections()
    assert result.status == "ok"
    assert list(result.counties) == ["king"]
    assert any("Snohomish" in w for w in result.warnings)


def test_recent_distinguishes_unsupported_counties_from_outages(service):
    result = service.list_recent_problem_inspections("Pierce County")
    assert result.status == "not_supported"
    mixed = service.list_recent_problem_inspections("King County, Snohomish County")
    assert mixed.status == "partial"
    assert set(mixed.counties) == {"king", "snohomish"}


def test_explicit_county_cannot_override_state(service):
    address = "123 Main St, Auburn, CA 95603"
    result = service.lookup_restaurant("Example", city="Auburn", address=address, county="king")
    assert result.status == "unsupported_county"
    assert searched(service) == []
    recent = service.list_recent_problem_inspections("king", city="San Jose, CA")
    assert recent.status == "unsupported_county"
