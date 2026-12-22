"""Which meals of the day a meal suits (app/meal_times.py)."""

from __future__ import annotations

import pytest

from app.meal_times import could_be, good_for
from app.models import MealSlot
from app.templates import MEAL_TEMPLATES

BREAKFAST, LUNCH, DINNER = list(MealSlot)


def test_a_built_in_meal_suits_what_it_says_however_it_is_capitalised() -> None:
    assert good_for([(1, "eggs on TOAST")], []) == {1: [BREAKFAST]}


def test_a_meal_suits_whatever_it_has_been_planned_as() -> None:
    assert good_for([(1, "Dhal")], [(1, DINNER), (1, LUNCH)]) == {1: [LUNCH, DINNER]}


def test_use_adds_to_what_a_built_in_meal_suits() -> None:
    known = good_for([(1, "Pancakes")], [(1, DINNER)])

    assert known == {1: [BREAKFAST, DINNER]}


def test_a_meal_nothing_is_known_about_is_left_out_and_could_be_anything() -> None:
    known = good_for([(1, "Dhal")], [])

    assert known == {}
    assert all(could_be(slot, 1, known) for slot in MealSlot)


def test_a_meal_known_as_one_thing_is_not_suggested_as_another() -> None:
    known = good_for([(1, "Porridge")], [])

    assert could_be(BREAKFAST, 1, known)
    assert not could_be(DINNER, 1, known)


@pytest.mark.parametrize("slot", list(MealSlot))
def test_there_are_enough_built_in_meals_to_offer_for_each(slot: MealSlot) -> None:
    assert sum(slot in template.good_for for template in MEAL_TEMPLATES) >= 6


def test_no_egg_dish_is_offered_as_a_lunch() -> None:
    """Eggs as the point of the dish; an egg in the fried rice is fine."""
    lunches = {t.name for t in MEAL_TEMPLATES if LUNCH in t.good_for}

    assert lunches.isdisjoint({"Eggs on Toast", "Omelette", "Bacon and Egg Rolls"})
