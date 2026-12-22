import { describe, expect, it } from "vitest";

import { choicesFor, couldBe, knownTimes, withMealTimes } from "@/lib/mealTimes";
import { makeMeal, makeTemplate } from "@/test/factories";

const oats = makeMeal({ id: 1, name: "Overnight Oats" });
const eggs = makeMeal({ id: 2, name: "Eggs on Toast" });
const soup = makeMeal({ id: 3, name: "Pumpkin Soup" });
const curry = makeMeal({ id: 4, name: "Curry" });
const known = knownTimes([
  { meal_id: 1, good_for: ["breakfast"] },
  { meal_id: 2, good_for: ["breakfast"] },
  { meal_id: 3, good_for: ["lunch", "dinner"] },
]);
const templates = [
  makeTemplate({ name: "Porridge", good_for: ["breakfast"] }),
  makeTemplate({ name: "Greek Salad", good_for: ["lunch", "dinner"] }),
  makeTemplate({ name: "Ham and Cheese Toasties", good_for: ["lunch"] }),
  makeTemplate({ name: "Pumpkin Soup", good_for: ["lunch", "dinner"] }),
  makeTemplate({ name: "Lasagne", good_for: ["dinner"] }),
];

type Options = Partial<Parameters<typeof choicesFor>[0]>;

/** The choices as [group, names], for reading at a glance. */
const choices = (options: Options) =>
  choicesFor({
    slot: "dinner",
    meals: [eggs, curry, oats, soup],
    templates,
    known,
    thisWeek: new Set(),
    ...options,
  }).map((group) => [
    group.label,
    group.items.map((item) =>
      item.kind === "meal" ? item.meal.name : item.kind === "idea" ? item.template.name : item.name,
    ),
  ]);

describe("what is offered", () => {
  it("for breakfast: their breakfasts, breakfasts to add, then the rest", () => {
    expect(choices({ slot: "breakfast" })).toEqual([
      ["Your breakfasts", ["Eggs on Toast", "Overnight Oats"]],
      ["Ideas", ["Porridge"]],
      ["Your other meals", ["Curry", "Pumpkin Soup"]],
    ]);
  });

  it("for lunch: never leads with a breakfast, nor suggests one", () => {
    expect(choices({ slot: "lunch" })).toEqual([
      ["Your lunches", ["Pumpkin Soup"]],
      // Made for lunch before as good for dinner; none they already have.
      ["Ideas", ["Ham and Cheese Toasties", "Greek Salad"]],
      // Eggs and oats can still be chosen, but come after what might suit.
      ["Your other meals", ["Curry", "Eggs on Toast", "Overnight Oats"]],
    ]);
  });

  it("for dinner: one list, with known breakfasts last", () => {
    expect(choices({ slot: "dinner" })).toEqual([
      [null, ["Curry", "Pumpkin Soup", "Eggs on Toast", "Overnight Oats"]],
    ]);
  });

  it("puts what this week already has first, whatever is known about it", () => {
    expect(choices({ slot: "lunch", thisWeek: new Set([4]) })[0]).toEqual([
      "Your lunches",
      ["Curry", "Pumpkin Soup"],
    ]);
  });

  it("shows a handful of ideas, and every match once something is typed", () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      makeTemplate({ name: `Bowl ${i}`, good_for: ["lunch"] }),
    );
    const ideas = (query: string) =>
      choices({ slot: "lunch", meals: [], templates: many, query })[0][1];

    expect(ideas("")).toHaveLength(5);
    expect(ideas("bowl")).toHaveLength(8);
  });

  it("leaves out groups with nothing matching", () => {
    expect(choices({ slot: "lunch", query: "egg" })).toEqual([
      ["Your other meals", ["Eggs on Toast"]],
    ]);
  });
});

describe("what is known", () => {
  it("takes a meal nothing is known about to suit anything", () => {
    expect(couldBe("breakfast", curry, known)).toBe(true);
    expect(couldBe("dinner", oats, known)).toBe(false);
  });

  it("adds to what was known, in the order meals are eaten", () => {
    expect(
      withMealTimes(
        [{ meal_id: 1, good_for: ["dinner"] }],
        [
          { meal_id: 1, good_for: ["breakfast"] },
          { meal_id: 2, good_for: ["lunch"] },
        ],
      ),
    ).toEqual([
      { meal_id: 1, good_for: ["breakfast", "dinner"] },
      { meal_id: 2, good_for: ["lunch"] },
    ]);
  });
});
