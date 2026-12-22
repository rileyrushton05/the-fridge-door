/**
 * Which meals of the day a meal suits, and so what to offer for each.
 *
 * The server says what is known (app/meal_times.py): the built-in meals'
 * own word, and how each meal has been planned before. A meal it says
 * nothing about could be anything.
 */

import { MEAL_SLOTS, type Meal, type MealSlot, type MealTemplate, type MealTimes } from "@/api/types";

export type KnownTimes = ReadonlyMap<number, readonly MealSlot[]>;

export const knownTimes = (times: readonly MealTimes[]): KnownTimes =>
  new Map(times.map((t) => [t.meal_id, t.good_for]));

/** Whether to suggest a meal: yes, unless it is known only as something else. */
export const couldBe = (slot: MealSlot, meal: Meal, known: KnownTimes): boolean =>
  known.get(meal.id)?.includes(slot) ?? true;

/** `current` with what has just been learned added to it. */
export function withMealTimes(
  current: readonly MealTimes[],
  learned: readonly MealTimes[],
): MealTimes[] {
  const slots = new Map(current.map((t) => [t.meal_id, new Set(t.good_for)]));
  for (const { meal_id, good_for } of learned) {
    slots.set(meal_id, new Set([...(slots.get(meal_id) ?? []), ...good_for]));
  }
  return [...slots].map(([meal_id, set]) => ({
    meal_id,
    good_for: MEAL_SLOTS.filter((slot) => set.has(slot)),
  }));
}

export type Choice =
  | { kind: "meal"; meal: Meal; thisWeek: boolean }
  /** A built-in meal they do not have yet: choosing it adds it. */
  | { kind: "idea"; template: MealTemplate }
  | { kind: "create"; name: string };

export interface ChoiceGroup {
  label: string | null;
  items: Choice[];
}

/** Ideas shown before anything is typed: enough to choose from, few enough
 *  to leave their own other meals in sight. */
const MAX_IDEAS = 5;

/**
 * The meals to choose from for one meal of a day, most likely first, with
 * those matching `query`.
 *
 * Dinner is one list, this week's first. Breakfast and lunch start with the
 * meals known to suit, then built-in ones to add, and then everything else
 * they have: leftover curry is a fine lunch, but not the first thing to
 * offer. Within "everything else", a meal known only as something different
 * (eggs on toast, at lunch) comes last.
 */
export function choicesFor({
  slot,
  meals,
  templates,
  known,
  thisWeek,
  query = "",
}: {
  slot: MealSlot;
  meals: readonly Meal[];
  templates: readonly MealTemplate[];
  known: KnownTimes;
  /** Meals already planned for this meal of the day, this week. */
  thisWeek: ReadonlySet<number>;
  query?: string;
}): ChoiceGroup[] {
  const needle = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const first = (test: (meal: Meal) => boolean) => (a: Meal, b: Meal) =>
    Number(test(b)) - Number(test(a));

  const ordered = meals
    .filter((meal) => matches(meal.name))
    .sort(first((meal) => couldBe(slot, meal, known)))
    .sort(first((meal) => thisWeek.has(meal.id)));
  const toItem = (meal: Meal): Choice => ({ kind: "meal", meal, thisWeek: thisWeek.has(meal.id) });

  if (slot === "dinner") return [{ label: null, items: ordered.map(toItem) }];

  const suits = (meal: Meal) =>
    thisWeek.has(meal.id) || (known.get(meal.id)?.includes(slot) ?? false);
  const have = new Set(meals.map((meal) => meal.name.toLowerCase()));
  const ideas = templates
    .filter((t) => t.good_for.includes(slot) && !have.has(t.name.toLowerCase()) && matches(t.name))
    // Ones made for this meal before ones that are as much a dinner.
    .sort((a, b) => a.good_for.length - b.good_for.length)
    .slice(0, needle ? undefined : MAX_IDEAS);

  return [
    { label: slot === "breakfast" ? "Your breakfasts" : "Your lunches", items: ordered.filter(suits).map(toItem) },
    { label: "Ideas", items: ideas.map((template): Choice => ({ kind: "idea", template })) },
    { label: "Your other meals", items: ordered.filter((meal) => !suits(meal)).map(toItem) },
  ].filter((group) => group.items.length > 0);
}
