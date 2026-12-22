"""Which meals of the day a meal suits, so porridge is not suggested for
dinner, nor a roast for breakfast.

Nobody is asked to label anything. What is known comes from two places: the
built-in meals say what they suit (app/templates.py), and a meal suits
whatever it has been planned as. A meal neither tells us about is left out,
which callers take as "could be anything".
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping

from app.models import MealSlot
from app.templates import MEAL_TEMPLATES

_BUILT_IN = {template.name.casefold(): template.good_for for template in MEAL_TEMPLATES}


def good_for(
    meals: Iterable[tuple[int, str]], planned: Iterable[tuple[int, MealSlot]]
) -> dict[int, list[MealSlot]]:
    """Meal id -> the meals of the day it suits, in the order they are eaten.

    `meals` is (id, name); `planned` is (meal id, slot) for any week. A meal
    is matched to a built-in one by name, so one renamed is judged only by
    how it is used.
    """
    found: defaultdict[int, set[MealSlot]] = defaultdict(set)
    for meal_id, slot in planned:
        found[meal_id].add(slot)
    known: dict[int, list[MealSlot]] = {}
    for meal_id, name in meals:
        slots = found[meal_id] | set(_BUILT_IN.get(name.casefold(), ()))
        if slots:
            known[meal_id] = [slot for slot in MealSlot if slot in slots]
    return known


def could_be(slot: MealSlot, meal_id: int, known: Mapping[int, list[MealSlot]]) -> bool:
    """Whether to suggest a meal for `slot`: yes, unless it is known only as
    something else."""
    return meal_id not in known or slot in known[meal_id]
