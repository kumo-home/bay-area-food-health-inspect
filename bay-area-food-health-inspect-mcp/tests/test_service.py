from copy import deepcopy
from urllib.parse import parse_qs, urlsplit

import pytest


def test_search_requires_branch_selection_and_reports_truncation(backend):
    service, source = backend
    second = {**source.rows["businesses"][0], "business_id": "PR101", "address": "200 EXAMPLE ST"}
    source.rows["businesses"].append(second)
    result = service.search_restaurants("example", city="Santa Clara", limit=1)
    assert result.status == "ambiguous"
    assert result.has_more is True
    assert result.county == "santa_clara"
    assert result.candidates[0].restaurant_id == "scc:PR100"
    assert result.candidates[0].address == "100 EXAMPLE ST"


def test_name_and_address_filters_are_escaped_literals(backend):
    service, source = backend
    source.rows["businesses"] = []
    service.search_restaurants("O'Brien') OR 1=1 --", city="Santa Clara", address="100 Ex'mple St")
    wheres = [parse_qs(urlsplit(url).query)["$where"][0] for url in source.calls]
    # by address first, whatever the registered name; then by name, letters and digits only
    assert "contains(upper(address),'100')" in wheres[0] and "upper(name)" not in wheres[0]
    names = [w for w in wheres if "upper(name)" in w]
    assert names and all("--" not in w and "1=1" not in w for w in names)


def test_address_only_search_with_city(backend):
    """Registered names often differ from the sign; the street address alone must work."""
    service, source = backend
    result = service.search_restaurants(None, city="Santa Clara", address="100 Example St")
    assert result.status == "ok"
    assert "name" not in parse_qs(urlsplit(source.calls[0]).query)["$where"][0]


def test_city_routes_to_its_county_and_never_queries_santa_clara(backend, others):
    service, source = backend
    result = service.search_restaurants("Example", city="Fremont")
    assert (result.status, result.county) == ("not_found", "alameda")
    assert others["alameda"].searched[0] == ("EXAMPLE", "Fremont", None)
    assert not source.calls


def test_no_city_searches_every_county(backend, others):
    service, source = backend
    result = service.search_restaurants("Example Kitchen")
    assert (result.status, result.county) == ("ok", "all")
    assert result.candidates[0].county == "santa_clara"
    assert all(o.searched for o in others.values())


def test_unknown_city_is_not_guessed(backend, others):
    service, source = backend
    result = service.search_restaurants("Example Kitchen", city="Atlantis")
    assert result.status == "unknown_city"
    assert "routing table" in result.message
    assert not source.calls and not any(o.searched for o in others.values())


@pytest.mark.parametrize(
    "kwargs",
    [{"city": "Napa"}, {"city": "Capitola"}, {"city": "Berkeley"}, {"jurisdiction": "napa"}],
)
def test_unsupported_place_is_never_queried(backend, others, kwargs):
    service, source = backend
    result = service.search_restaurants("Example", **kwargs)
    assert result.status == "unsupported_county"
    assert result.message
    assert not source.calls and not any(o.searched for o in others.values())


def test_berkeley_points_to_city_health_department(backend):
    service, source = backend
    result = service.lookup_restaurant("Chez Panisse", city="Berkeley")
    assert result.status == "unsupported_county"
    assert "Berkeley" in result.where_to_look
    assert not source.calls


@pytest.mark.parametrize(
    "query,limit", [("  ", 10), ("x" * 201, 10), ("Example", 0), ("Example", 51)]
)
def test_invalid_search_does_not_hit_network(backend, query, limit):
    service, source = backend
    result = service.search_restaurants(query, city="Santa Clara", limit=limit)
    assert result.status == "invalid_argument"
    assert not source.calls


def test_not_found_is_distinct_from_source_failure(backend):
    service, source = backend
    source.rows["businesses"] = []
    assert service.search_restaurants("Missing", city="San Jose").status == "not_found"
    source.fail.add("businesses")
    assert service.search_restaurants("Different", city="San Jose").status == "source_unavailable"


def test_lookup_returns_history_and_official_links_in_one_call(backend):
    service, _ = backend
    result = service.lookup_restaurant("Example Kitchen", city="Santa Clara")
    assert (result.status, result.county, result.facility_count) == ("ok", "santa_clara", 1)
    facility = result.facilities[0]
    assert facility.restaurant.restaurant_id == "scc:PR100"
    assert [i.result for i in facility.inspections] == ["pass", "closure"]
    assert facility.source_links[0].kind == "official_pdf"
    assert facility.source_links[0].url.endswith("DA200.pdf")


def test_lookup_without_city_covers_every_county(backend, others):
    service, _ = backend
    result = service.lookup_restaurant("Example Kitchen")
    assert result.status == "ok"
    assert result.facilities[0].county == "santa_clara"
    assert all(o.searched for o in others.values())


def test_lookup_rejects_address_only_without_place(backend):
    service, source = backend
    assert service.lookup_restaurant(None, address="100 Example St").status == "invalid_argument"
    assert service.lookup_restaurant(None).status == "invalid_argument"
    assert not source.calls


def test_typo_field_joins_violations_and_preserves_follow_up(backend):
    service, source = backend
    result = service.get_restaurant_health("scc:PR100")
    assert result.status == "ok"
    followup, routine = result.inspections
    assert followup.inspection_id == "DA200"
    assert followup.date == "2026-12-03"
    assert followup.result == "pass"
    assert followup.score is None
    assert followup.critical_violation_count == 0
    assert routine.result == "closure"
    assert routine.score == 72
    assert routine.critical_violation_count == 1
    assert routine.violations[0].code == "K07"
    assert all(inspection.violations_complete for inspection in result.inspections)
    assert len(result.sources) == 3
    assert [link.kind for link in result.source_links] == ["official_pdf", "official_pdf"]
    inspection_query = parse_qs(urlsplit(source.calls[1]).query)
    assert inspection_query["$order"] == ["date DESC,inpsection_id DESC"]
    violation_query = parse_qs(urlsplit(source.calls[2]).query)
    assert violation_query["$where"] == ["inspection_id in('DA200','DA100')"]


def test_violation_failure_never_becomes_zero_violations(backend):
    service, source = backend
    source.fail.add("violations")
    result = service.get_restaurant_health("scc:PR100")
    assert result.status == "partial"
    assert len(result.inspections) == 2
    assert all(i.violations is None for i in result.inspections)
    assert all(i.critical_violation_count is None for i in result.inspections)
    assert all(not i.violations_complete for i in result.inspections)


def test_truncated_violations_do_not_claim_complete_counts(backend):
    service, source = backend
    source.rows["violations"] *= 1001
    result = service.get_restaurant_health("scc:PR100")
    assert result.status == "partial"
    assert len(result.inspections[1].violations) == 1000
    assert all(not i.violations_complete for i in result.inspections)
    assert all(i.critical_violation_count is None for i in result.inspections)


def test_unknown_placard_and_critical_flag_stay_unknown(backend):
    service, source = backend
    source.rows["inspections"][1]["result"] = "X"
    source.rows["violations"][0]["critical"] = "unclear"
    result = service.get_restaurant_health("scc:PR100")
    assert result.inspections[1].result == "unknown"
    assert result.inspections[1].placard_code == "X"
    assert result.inspections[1].critical_violation_count is None


def test_inspection_failure_and_empty_history_are_distinct(backend):
    service, source = backend
    source.rows["inspections"] = []
    result = service.get_restaurant_health("scc:PR100")
    assert result.status == "no_inspections"
    assert result.restaurant is not None
    source.fail.add("inspections")
    # A different history limit bypasses the previous cached query.
    result = service.get_restaurant_health("scc:PR100", history_limit=3)
    assert result.status == "source_unavailable"
    assert result.restaurant is not None


@pytest.mark.parametrize("history_limit", [1, 5])
def test_same_day_results_warn_that_order_is_unknown(backend, history_limit):
    service, source = backend
    source.rows["inspections"][0]["date"] = source.rows["inspections"][1]["date"]
    result = service.get_restaurant_health("scc:PR100", history_limit=history_limit)
    assert any("is unknown" in note and "2026-12-01" in note for note in result.warnings)


def test_history_limit_exposes_more_records(backend):
    service, _ = backend
    result = service.get_restaurant_health("scc:PR100", history_limit=1)
    assert result.has_more_history
    assert len(result.inspections) == 1


@pytest.mark.parametrize("restaurant_id", ["PR100", "scc:PR100' OR true", "scc:", "", "zz:PR100"])
def test_invalid_ids_never_query_upstream(backend, restaurant_id):
    service, source = backend
    assert service.get_restaurant_health(restaurant_id).status == "invalid_argument"
    assert not source.calls


def test_other_county_ids_go_to_that_county(backend):
    service, source = backend
    assert service.get_restaurant_health("sf:69680").status == "not_found"
    assert not source.calls


def test_coverage_lists_every_county_and_keeps_dates_apart(backend):
    service, _ = backend
    result = service.get_data_coverage()
    assert result.status == "ok"
    assert set(result.counties) == {
        "santa_clara",
        "alameda",
        "san_francisco",
        "san_mateo",
        "marin",
        "contra_costa",
    }
    scc = result.counties["santa_clara"]
    assert scc["feed_date"] == "2026-12-07"
    assert scc["latest_inspection_date"] == "2026-12-04"
    assert scc["earliest_inspection_date"] == "2024-12-09"
    assert scc["inspection_count"] == 23


def test_coverage_of_one_county_degrades_independently(backend):
    service, source = backend
    source.fail.add("inspections")
    assert service.get_data_coverage("Santa Clara").status == "partial"
    source.fail.add("feed_info")
    service.settings.cache_path.unlink()
    assert service.get_data_coverage("santa_clara").status == "source_unavailable"
    assert service.get_data_coverage("napa").status == "unsupported_county"


def test_malformed_records_do_not_become_clean_results(backend):
    service, source = backend
    source.rows["inspections"] = [deepcopy(source.rows["inspections"][0])]
    source.rows["inspections"][0].pop("inpsection_id")
    assert service.get_restaurant_health("scc:PR100").status == "source_unavailable"


def test_recent_rejects_long_windows_without_querying(backend):
    service, source = backend
    assert service.list_recent_problem_inspections(days=94).status == "invalid_argument"
    assert not source.calls


def test_recent_lists_problem_placards_with_county(backend):
    service, source = backend
    result = service.list_recent_problem_inspections(county="santa_clara", days=93)
    assert result.status == "ok"
    params = parse_qs(urlsplit(source.calls[0]).query)
    assert "result in('Y','R')" in params["$where"][0]
    assert all(item.county == "santa_clara" for item in result.items)


def test_lookup_keeps_address_when_searching_every_county(backend, others):
    service, _ = backend
    result = service.lookup_restaurant("Example Kitchen", address="100 Example Street")
    assert (result.status, result.match_level) == ("ok", "confirmed")
    assert result.facilities[0].restaurant.match.address == "same"
    assert all(o.searched[0][2] == "100 Example Street" for o in others.values())


def test_full_address_supplies_the_city(backend, others):
    service, _ = backend
    result = service.lookup_restaurant(None, address="100 Example St, Santa Clara, CA 95050")
    assert (result.status, result.county, result.match_level) == ("ok", "santa_clara", "address")
    assert not any(o.searched for o in others.values())


def test_other_name_at_the_address_is_offered_not_reported(backend):
    service, _ = backend
    result = service.lookup_restaurant(
        "Golden Dragon", city="Santa Clara", address="100 Example St"
    )
    assert (result.status, result.match_level) == ("ambiguous", "candidates")
    assert result.facilities == []
    assert result.candidates[0].restaurant_id == "scc:PR100"
    assert result.candidates[0].match.name == "different"


@pytest.mark.parametrize(
    "where", [{"city": "Seattle"}, {"county": "king"}, {"address": "1 Pike St, Tacoma, WA 98402"}]
)
def test_seattle_places_point_to_the_other_server(backend, others, where):
    service, source = backend
    result = service.lookup_restaurant("Example Kitchen", **where)
    assert result.status == "unsupported_county"
    assert "seattle-food-health-inspect-mcp" in result.where_to_look
    assert not source.calls and not any(a.searched for a in others.values())


def test_only_bay_area_counties_are_loaded(backend):
    service, _ = backend
    assert len(service.instances) == 6 and "king" not in service.instances
    assert service.get_restaurant_health("king:PFE-PR-1").status == "unsupported_county"
    assert service.list_recent_problem_inspections("king").status == "unsupported_county"
