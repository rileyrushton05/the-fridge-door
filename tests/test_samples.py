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
