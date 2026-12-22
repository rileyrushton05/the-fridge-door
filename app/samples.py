"""What a new guest starts with, so the app explains itself on first load.

A week planned around the day they arrive, not around fixed weekdays: the
first page is about tonight, so tonight always has a meal, and so does
tomorrow. Two days further on are left empty, to show what an unplanned day
looks like, and two of the meals are planned on no day, so there is
something to fill the gaps with. The planned meals share ingredients (mince,
pasta, rice), so the grocery list has something real to total.

Built from MEAL_TEMPLATES, so there is no second set of demo content to keep
in step.
"""

from __future__ import annotations

from datetime import date, timedelta

from sqlmodel import Session

from app.models import (
    DayOfWeek,
    Ingredient,
    Meal,
    MealIngredient,
    MealSlot,
    persisted_id,
)
from app.parsing import canonical_unit
from app.repositories import MealRepository, WeeklyPlanRepository
from app.templates import MEAL_TEMPLATES

#: Days from today -> (meal, servings planned). Days past Sunday wrap round
#: to the start of the same week. Tomorrow's servings differ from the
#: recipe's, so the scaling is visible too.
SAMPLE_PLAN = {
    0: ("Spaghetti Bolognese", 4),
    1: ("Vegetable Curry", 2),
    3: ("Tacos", 4),
    5: ("Pesto Pasta", 4),
    6: ("Teriyaki Salmon", 4),
}
#: In the list of meals, but on no day.
UNPLANNED_MEALS = ("Butter Chicken", "Mushroom Risotto")
SAMPLE_MEALS = (*(name for name, _ in SAMPLE_PLAN.values()), *UNPLANNED_MEALS)

_TEMPLATES = {template.name: template for template in MEAL_TEMPLATES}


def sample_week(today: date) -> dict[DayOfWeek, tuple[str, int]]:
    """The (meal name, servings) for each planned day of today's week."""
    days = list(DayOfWeek)
    return {
        days[(today.weekday() + offset) % len(days)]: planned
        for offset, planned in SAMPLE_PLAN.items()
    }


def add_samples(session: Session, user_id: int, today: date) -> None:
    """Give a new account the sample meals, planned in the week of `today`.

    The caller must already have declared `user_id` for row-level security
    (`app.db.act_as`); these writes go through the policies like any other.
    """
    meals = MealRepository(session, user_id=user_id).add_from_templates(
        [_TEMPLATES[name] for name in SAMPLE_MEALS]
    )
    ids = {meal.name: persisted_id(meal) for meal in meals}
    WeeklyPlanRepository(session, user_id=user_id).set_week(
        today - timedelta(days=today.weekday()),
        {
            (day, MealSlot.DINNER): (ids[name], servings)
            for day, (name, servings) in sample_week(today).items()
        },
    )


def clear_samples(meals: MealRepository) -> list[int]:
    """Delete the sample meals nobody has changed, and return their ids.

    Any day they were planned on is cleared, as when deleting a meal by hand.
    A sample whose name, servings or ingredients were changed is that
    person's own work now, and stays, on its days too. Told apart by
    comparing with the templates, so nothing has to record which meals were
    samples.
    """
    untouched = [
        persisted_id(meal)
        for meal, lines in meals.list_all_with_ingredients()
        if meal.name in SAMPLE_MEALS and _is_as_given(meal, lines)
    ]
    if untouched:
        meals.delete_many(untouched)
    return untouched


def _is_as_given(meal: Meal, lines: list[tuple[MealIngredient, Ingredient]]) -> bool:
    template = _TEMPLATES[meal.name]
    return meal.servings == template.servings and {
        (ingredient.name.lower(), link.qty, link.unit) for link, ingredient in lines
    } == {
        (item.name.lower(), item.qty, canonical_unit(item.unit))
        for item in template.ingredients
    }
