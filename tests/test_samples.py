"""The sample week a new guest starts with (app/samples.py)."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.models import DayOfWeek
from app.samples import SAMPLE_MEALS, UNPLANNED_MEALS, sample_week
from tests.api_client import api_client

MONDAY = date(2026, 8, 3)
WEDNESDAY = "2026-08-05"


@pytest.fixture
def anonymous(db):
    with api_client(as_guest=False) as client:
        yield client


@pytest.fixture
def sampled(anonymous):
    """A guest given the samples on a Wednesday."""
    response = anonymous.post("/api/auth/guest", json={"sample_week": WEDNESDAY})
    assert response.status_code == 201
    return anonymous


@pytest.mark.parametrize("offset", range(7))
def test_whatever_the_day_tonight_and_tomorrow_are_planned(offset):
    planned = sample_week(MONDAY + timedelta(days=offset))
    days = list(DayOfWeek)

    assert planned[days[offset]] == ("Spaghetti Bolognese", 4)
    # Tomorrow, except on a Sunday, when the week has no tomorrow.
    assert planned[days[(offset + 1) % 7]] == ("Vegetable Curry", 2)
    assert len(planned) == 5


def test_a_guest_can_start_with_sample_meals_planned_around_today(sampled):
    meals = sampled.get("/api/meals").json()
    assert [m["name"] for m in meals] == list(SAMPLE_MEALS)
    assert all(m["ingredients"] for m in meals)

    names = {m["id"]: m["name"] for m in meals}
    plan = sampled.get("/api/plan/2026-08-03").json()["days"]
    planned = {
        d["day"]: (names[d["meal_id"]], d["servings"])
        for d in plan
        if d["meal_id"] is not None
    }
    assert planned == {
        "Monday": ("Pesto Pasta", 4),
        "Tuesday": ("Teriyaki Salmon", 4),
        "Wednesday": ("Spaghetti Bolognese", 4),
        "Thursday": ("Vegetable Curry", 2),
        "Saturday": ("Tacos", 4),
    }


def test_the_sample_grocery_list_adds_up_shared_ingredients(sampled):
    lines = {
        line["name"]: line["display"]
        for line in sampled.get("/api/grocery-list/2026-08-03").json()
    }
    assert lines["Beef Mince"] == "1 kg"
    assert lines["Pasta"] == "800 g"
    assert lines["Rice"] == "450 g"
    # Nobody can buy half a lettuce.
    assert not [display for display in lines.values() if ".5" in display]


def test_the_sample_leaves_something_to_fill_the_empty_days_with(sampled):
    meals = {m["id"]: m["name"] for m in sampled.get("/api/meals").json()}
    plan = sampled.get("/api/plan/2026-08-03").json()["days"]
    suggested = sampled.get(
        "/api/plan/2026-08-03/suggestions",
        params={
            "empty": ["Friday", "Sunday"],
            "planned": [d["meal_id"] for d in plan if d["meal_id"] is not None],
        },
    ).json()["days"]
    assert {meals[d["meal_id"]] for d in suggested} == set(UNPLANNED_MEALS)


def test_a_guest_who_asks_for_nothing_starts_empty(anonymous):
    anonymous.post("/api/auth/guest")
    assert anonymous.get("/api/meals").json() == []


def test_samples_keep_signing_up_meaningful(sampled):
    signup = {"email": "cook@example.com", "password": "lettuce harbour spoon"}
    assert sampled.post("/api/auth/signup", json=signup).status_code == 200
    assert len(sampled.get("/api/meals").json()) == len(SAMPLE_MEALS)


# --- Starting with an empty week ----------------------------------------------


def _meals(client) -> dict[str, dict]:
    return {m["name"]: m for m in client.get("/api/meals").json()}


def _planned(client) -> dict[str, int]:
    days = client.get("/api/plan/2026-08-03").json()["days"]
    return {d["day"]: d["meal_id"] for d in days if d["meal_id"] is not None}


def test_clearing_removes_every_sample_and_empties_the_week(sampled):
    ids = {m["id"] for m in _meals(sampled).values()}

    response = sampled.delete("/api/samples")

    assert response.status_code == 200
    assert set(response.json()["meal_ids"]) == ids
    assert _meals(sampled) == {}
    assert _planned(sampled) == {}
    assert sampled.get("/api/grocery-list/2026-08-03").json() == []


def test_clearing_keeps_meals_the_guest_added(sampled):
    mine = sampled.post("/api/meals", json={"name": "Laksa", "servings": 2}).json()
    day = {"day": "Friday", "meal_id": mine["id"], "servings": 2}
    sampled.put("/api/plan/2026-08-03", json={"days": [day]})
    # From the same templates, but never one of the samples.
    sampled.post("/api/meals/from-template/Pad Thai")

    sampled.delete("/api/samples")

    assert set(_meals(sampled)) == {"Laksa", "Pad Thai"}
    assert _planned(sampled) == {"Friday": mine["id"]}


def _rename(client, meal):
    body = {"name": "My Tacos", "servings": 4}
    return client.patch(f"/api/meals/{meal['id']}", json=body)


def _serve_six(client, meal):
    body = {"name": "Tacos", "servings": 6}
    return client.patch(f"/api/meals/{meal['id']}", json=body)


def _add_ingredient(client, meal):
    body = {"name": "Coriander", "qty": 1, "unit": "bunch"}
    return client.post(f"/api/meals/{meal['id']}/ingredients", json=body)


def _change_an_amount(client, meal):
    line = meal["ingredients"][0]
    return client.patch(
        f"/api/meals/{meal['id']}/ingredients/{line['ingredient_id']}",
        json={"qty": line["qty"] + 1, "unit": line["unit"]},
    )


def _remove_ingredient(client, meal):
    line = meal["ingredients"][0]
    return client.delete(f"/api/meals/{meal['id']}/ingredients/{line['ingredient_id']}")


@pytest.mark.parametrize(
    "change",
    [_rename, _serve_six, _add_ingredient, _change_an_amount, _remove_ingredient],
)
def test_clearing_keeps_a_sample_the_guest_changed_and_its_day(sampled, change):
    tacos = _meals(sampled)["Tacos"]
    assert change(sampled, tacos).status_code == 200

    sampled.delete("/api/samples")

    assert [m["id"] for m in _meals(sampled).values()] == [tacos["id"]]
    assert _planned(sampled) == {"Saturday": tacos["id"]}


def test_clearing_twice_is_harmless(sampled):
    sampled.delete("/api/samples")

    again = sampled.delete("/api/samples")

    assert again.status_code == 200
    assert again.json() == {"meal_ids": []}


def test_clearing_touches_nobody_elses_samples(sampled):
    with api_client(as_guest=False) as other:
        other.post("/api/auth/guest", json={"sample_week": WEDNESDAY})

        sampled.delete("/api/samples")

        assert set(_meals(other)) == set(SAMPLE_MEALS)
        assert len(_planned(other)) == 5


def test_clearing_needs_a_session(anonymous):
    assert anonymous.delete("/api/samples").status_code == 401
