import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AppState, Day, DayAssignment, Meal, PlanSuggestions, WeekPlan } from "@/api/types";
import { WeeklyPlanTab } from "@/components/WeeklyPlanTab";
import { makeMeal, makeState, makeTemplate } from "@/test/factories";

const WEEK = "2026-08-03";
const spaghetti = makeMeal({ id: 1, name: "Spaghetti", servings: 4 });
const tacos = makeMeal({ id: 2, name: "Tacos", servings: 2 });
const curry = makeMeal({ id: 3, name: "Curry", servings: 6 });

const echo = async (week: string, days: DayAssignment[]): Promise<WeekPlan | null> => ({
  week_start: week,
  days,
});

function renderPlan(state: Partial<AppState> = {}) {
  const props = {
    state: makeState({ week_start: WEEK, meals: [spaghetti, tacos, curry], ...state }),
    pending: false,
    onSave: vi.fn(echo),
    onCopyPrevious: vi.fn(async (): Promise<WeekPlan | null> => null),
    onCreateMeal: vi.fn(async (): Promise<Meal | null> => null),
    onAddFromTemplate: vi.fn(async (): Promise<Meal | null> => null),
    onSuggest: vi.fn(
      async (_week: string, _empty: Day[], _planned: number[]): Promise<PlanSuggestions | null> =>
        null,
    ),
  };
  return { ...render(<WeeklyPlanTab {...props} />), props };
}

const day = (name: string) => screen.getByRole("listitem", { name });
const picker = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}:`) });
const saveState = () => screen.getByText(/^(Saving…|Saved|Not saved)$/);

/** Open a day's search, waiting for the cursor to arrive as a person would. */
async function open(user: UserEvent, dayName: string) {
  await user.click(picker(dayName));
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Search meals" })).toHaveFocus());
}

/** Open a day, type, and take the first match, as a keyboard user would. */
async function choose(user: UserEvent, dayName: string, typed: string) {
  await open(user, dayName);
  await user.keyboard(typed);
  // The meal, and below it the offer to create a new meal by that name.
  await screen.findAllByRole("option", { name: new RegExp(typed, "i") });
  await user.keyboard("{Enter}");
}

/** The days sent in the most recent save, by day. */
function lastSaved(onSave: ReturnType<typeof vi.fn>): Record<string, DayAssignment> {
  const call = onSave.mock.lastCall;
  if (!call) throw new Error("Nothing has been saved.");
  return Object.fromEntries((call[1] as DayAssignment[]).map((d) => [d.day, d]));
}

describe("the week", () => {
  it("shows every day with its date, and how much of the week is planned", () => {
    renderPlan({
      plan: [
        { day: "Monday", slot: "dinner", meal_id: 1, servings: 4 },
        { day: "Thursday", slot: "dinner", meal_id: 2, servings: 2 },
      ],
    });

    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    expect(day("Monday")).toHaveTextContent("Mon 3");
    expect(day("Sunday")).toHaveTextContent("Sun 9");
    expect(screen.getByText("of 7 nights planned").parentElement).toHaveTextContent(
      "2 of 7 nights planned",
    );
    expect(picker("Monday")).toHaveAccessibleName("Monday: Spaghetti");
    expect(picker("Tuesday")).toHaveAccessibleName("Tuesday: Add a meal");
    expect(within(day("Thursday")).getByText("2")).toBeInTheDocument();
  });
});

describe("choosing a meal", () => {
  it("plans it with a few letters and Enter, and saves straight away", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan();

    await choose(user, "Tuesday", "tac");

    expect(picker("Tuesday")).toHaveAccessibleName("Tuesday: Tacos");
    expect(props.onSave).toHaveBeenCalledWith(WEEK, expect.any(Array));
    // A new day starts at the recipe's own servings.
    expect(lastSaved(props.onSave).Tuesday).toEqual({ day: "Tuesday", slot: "dinner", meal_id: 2, servings: 2 });
    // Every day is sent, planned or not: the API replaces the week.
    expect(props.onSave.mock.lastCall?.[1]).toHaveLength(7);
  });

  it("keeps a day's servings when swapping its meal", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ plan: [{ day: "Monday", slot: "dinner", meal_id: 1, servings: 3 }] });

    await choose(user, "Monday", "curry");

    expect(lastSaved(props.onSave).Monday).toEqual({ day: "Monday", slot: "dinner", meal_id: 3, servings: 3 });
  });

  it("lists meals already planned this week first", async () => {
    const user = userEvent.setup();
    renderPlan({ plan: [{ day: "Friday", slot: "dinner", meal_id: 3, servings: 6 }] });

    await open(user, "Monday");
    const options = await screen.findAllByRole("option");

    expect(options[0]).toHaveTextContent("Curry");
    expect(options[0]).toHaveTextContent("This week");
  });

  it("creates a meal that does not exist yet, and plans it", async () => {
    const user = userEvent.setup();
    const pie = makeMeal({ id: 9, name: "Fish Pie", servings: 4 });
    const { props } = renderPlan();
    props.onCreateMeal.mockResolvedValue(pie);

    await open(user, "Wednesday");
    await user.keyboard("Fish Pie");
    await user.click(await screen.findByRole("option", { name: /New meal “Fish Pie”/ }));

    expect(props.onCreateMeal).toHaveBeenCalledWith("Fish Pie", 4);
    await waitFor(() =>
      expect(lastSaved(props.onSave).Wednesday).toEqual({
        day: "Wednesday",
        slot: "dinner",
        meal_id: 9,
        servings: 4,
      }),
    );
  });

  it("does nothing when a letter is typed on a closed day", async () => {
    // A native select picks an option on a keypress; with saving as you go,
    // tabbing through the week and typing would plan meals by accident.
    const user = userEvent.setup();
    const { props } = renderPlan();

    picker("Monday").focus();
    await user.keyboard("t");

    expect(props.onSave).not.toHaveBeenCalled();
    expect(picker("Monday")).toHaveAccessibleName("Monday: Add a meal");
  });

  it("choosing the meal a day already has changes nothing", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ plan: [{ day: "Monday", slot: "dinner", meal_id: 1, servings: 4 }] });

    await choose(user, "Monday", "spag");

    expect(props.onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not offer to create a meal that already exists", async () => {
    const user = userEvent.setup();
    renderPlan();

    await open(user, "Monday");
    await user.keyboard("tacos");

    expect(await screen.findByRole("option", { name: /Tacos/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /New meal/ })).not.toBeInTheDocument();
  });
});

describe("servings and clearing", () => {
  const planned = { plan: [{ day: "Monday" as const, slot: "dinner" as const, meal_id: 1, servings: 2 }] };

  it("steps servings up and down, never below one", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan(planned);

    await user.click(screen.getByRole("button", { name: "More servings on Monday" }));
    expect(lastSaved(props.onSave).Monday.servings).toBe(3);

    await user.click(screen.getByRole("button", { name: "Fewer servings on Monday" }));
    await user.click(screen.getByRole("button", { name: "Fewer servings on Monday" }));
    expect(lastSaved(props.onSave).Monday.servings).toBe(1);
    expect(screen.getByRole("button", { name: "Fewer servings on Monday" })).toBeDisabled();
  });

  it("clears a day", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan(planned);

    await user.click(screen.getByRole("button", { name: "Clear Monday" }));

    expect(lastSaved(props.onSave).Monday).toEqual({ day: "Monday", slot: "dinner", meal_id: null, servings: null });
    expect(picker("Monday")).toHaveAccessibleName("Monday: Add a meal");
  });
});

describe("saving", () => {
  it("says when it is saving and when it is saved", async () => {
    const user = userEvent.setup();
    let finish!: (plan: WeekPlan) => void;
    const { props } = renderPlan();
    props.onSave.mockImplementation(() => new Promise((resolve) => (finish = resolve)));

    await choose(user, "Monday", "spag");
    expect(saveState()).toHaveTextContent("Saving…");

    await act(async () => finish({ week_start: WEEK, days: [] }));
    expect(saveState()).toHaveTextContent("Saved");
  });

  it("merges changes made during a save into one follow-up save", async () => {
    const user = userEvent.setup();
    const finishers: ((plan: WeekPlan) => void)[] = [];
    const { props } = renderPlan({ plan: [{ day: "Monday", slot: "dinner", meal_id: 1, servings: 2 }] });
    props.onSave.mockImplementation(() => new Promise((resolve) => finishers.push(resolve)));
    const more = screen.getByRole("button", { name: "More servings on Monday" });

    await user.click(more); // 3, sent
    await user.click(more); // 4, waits
    await user.click(more); // 5, replaces 4
    expect(props.onSave).toHaveBeenCalledTimes(1);

    await act(async () => finishers[0]({ week_start: WEEK, days: [] }));
    expect(props.onSave).toHaveBeenCalledTimes(2);
    expect(lastSaved(props.onSave).Monday.servings).toBe(5);
  });

  it("puts back what is really saved when a save fails", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ plan: [{ day: "Monday", slot: "dinner", meal_id: 1, servings: 4 }] });
    props.onSave.mockResolvedValue(null);

    await choose(user, "Monday", "tacos");

    await waitFor(() => expect(saveState()).toHaveTextContent("Not saved"));
    expect(picker("Monday")).toHaveAccessibleName("Monday: Spaghetti");
  });

  it("saves to the week the change was made in, even after changing week", async () => {
    const user = userEvent.setup();
    let finish!: (plan: WeekPlan) => void;
    const { props, rerender } = renderPlan();
    props.onSave.mockImplementation(() => new Promise((resolve) => (finish = resolve)));

    await choose(user, "Monday", "spag");
    rerender(
      <WeeklyPlanTab
        {...props}
        state={makeState({ week_start: "2026-08-10", meals: [spaghetti, tacos, curry] })}
      />,
    );
    await act(async () => finish({ week_start: WEEK, days: [] }));

    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onSave).toHaveBeenCalledWith(WEEK, expect.any(Array));
    // The new week shows its own (empty) plan, not the change.
    expect(picker("Monday")).toHaveAccessibleName("Monday: Add a meal");
  });
});

describe("undo", () => {
  it("puts the week back as it was before the last change", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ plan: [{ day: "Monday", slot: "dinner", meal_id: 1, servings: 4 }] });

    await choose(user, "Monday", "tacos");
    await user.click(screen.getByRole("button", { name: "Undo Tacos on Monday" }));

    expect(lastSaved(props.onSave).Monday).toEqual({ day: "Monday", slot: "dinner", meal_id: 1, servings: 4 });
    expect(picker("Monday")).toHaveAccessibleName("Monday: Spaghetti");
    expect(screen.queryByRole("button", { name: /^Undo/ })).not.toBeInTheDocument();
  });

  it("undoes copying last week", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ plan: [{ day: "Monday", slot: "dinner", meal_id: 1, servings: 4 }] });
    props.onCopyPrevious.mockResolvedValue({ week_start: WEEK, days: [] });

    await user.click(screen.getByRole("button", { name: /copy last week/i }));
    expect(props.onCopyPrevious).toHaveBeenCalledWith(WEEK);
    await user.click(await screen.findByRole("button", { name: "Undo copying last week" }));

    expect(lastSaved(props.onSave).Monday).toEqual({ day: "Monday", slot: "dinner", meal_id: 1, servings: 4 });
  });

  it("is forgotten on changing week, where it would rewrite the wrong week", async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderPlan();

    await choose(user, "Monday", "spag");
    expect(screen.getByRole("button", { name: /^Undo/ })).toBeInTheDocument();
    rerender(
      <WeeklyPlanTab
        {...props}
        state={makeState({ week_start: "2026-08-10", meals: [spaghetti, tacos, curry] })}
      />,
    );

    expect(screen.queryByRole("button", { name: /^Undo/ })).not.toBeInTheDocument();
  });

  it("is not offered when a copy fails", async () => {
    const user = userEvent.setup();
    renderPlan();

    await user.click(screen.getByRole("button", { name: /copy last week/i }));

    expect(screen.queryByRole("button", { name: /^Undo/ })).not.toBeInTheDocument();
  });
});

describe("filling empty days", () => {
  const fill = () => screen.getByRole("button", { name: /^Fill / });

  it("asks for meals for the empty days, sending what is already planned", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({
      plan: [{ day: "Tuesday", slot: "dinner", meal_id: 1, servings: 4 }],
    });

    expect(fill()).toHaveTextContent("Fill 6 empty days");
    await user.click(fill());

    expect(props.onSuggest).toHaveBeenCalledWith(
      WEEK,
      ["Monday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      [1],
    );
  });

  it("plans every suggestion as one change, saved at once, each at its recipe's servings", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan();
    props.onSuggest.mockResolvedValue({
      week_start: WEEK,
      days: [
        { day: "Monday", slot: "dinner", meal_id: 3, servings: null },
        { day: "Tuesday", slot: "dinner", meal_id: 2, servings: null },
        { day: "Wednesday", slot: "dinner", meal_id: 1, servings: null },
      ],
    });

    await user.click(fill());

    await waitFor(() => expect(lastSaved(props.onSave).Monday).toMatchObject({ meal_id: 3, servings: 6 }));
    expect(lastSaved(props.onSave).Tuesday).toMatchObject({ meal_id: 2, servings: 2 });
    expect(lastSaved(props.onSave).Wednesday).toMatchObject({ meal_id: 1, servings: 4 });
    expect(picker("Monday")).toHaveAccessibleName(/Curry/);
  });

  it("is undone in one step", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan();
    props.onSuggest.mockResolvedValue({
      week_start: WEEK,
      days: [
        { day: "Monday", slot: "dinner", meal_id: 3, servings: null },
        { day: "Tuesday", slot: "dinner", meal_id: 2, servings: null },
      ],
    });

    await user.click(fill());
    await user.click(await screen.findByRole("button", { name: "Undo filling 2 empty days" }));

    await waitFor(() => expect(lastSaved(props.onSave).Monday.meal_id).toBeNull());
    expect(lastSaved(props.onSave).Tuesday.meal_id).toBeNull();
  });

  it("says so when there were not enough meals for every day", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ meals: [curry] });
    props.onSuggest.mockResolvedValue({
      week_start: WEEK,
      days: [{ day: "Monday", slot: "dinner", meal_id: 3, servings: null }],
    });

    await user.click(fill());

    expect(await screen.findByText(/Filled 1 of 7 empty days/)).toBeInTheDocument();
  });

  it("ignores suggestions that arrive for a week no longer shown", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan();
    props.onSuggest.mockResolvedValue({
      week_start: "2026-07-27",
      days: [{ day: "Monday", slot: "dinner", meal_id: 3, servings: null }],
    });

    await user.click(fill());

    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("is not offered when every day is planned, or every meal is already on the week", () => {
    renderPlan({
      meals: [spaghetti, tacos],
      plan: [
        { day: "Monday", slot: "dinner", meal_id: 1, servings: 4 },
        { day: "Tuesday", slot: "dinner", meal_id: 2, servings: 2 },
      ],
    });

    expect(screen.queryByRole("button", { name: /^Fill / })).toBeNull();
  });
});

describe("breakfast and lunch", () => {
  const oats = makeMeal({
    id: 5,
    name: "Overnight Oats",
    servings: 2,
    ingredients: [{ ingredient_id: 1, name: "Rolled Oats", qty: 100, unit: "g" }],
  });
  const soup = makeMeal({ id: 6, name: "Soup", servings: 4 });
  const meals = [spaghetti, tacos, oats, soup];
  const breakfast = (on: Day, meal_id: number | null = 5, servings = 1) =>
    ({ day: on, slot: "breakfast", meal_id, servings: meal_id ? servings : null }) as DayAssignment;

  /** What the last save said about breakfasts and lunches. */
  const extrasSaved = (onSave: ReturnType<typeof vi.fn>) =>
    ((onSave.mock.lastCall?.[1] ?? []) as DayAssignment[]).filter((d) => d.slot !== "dinner");
  const add = (on: string) =>
    screen.getByRole("button", { name: new RegExp(`^Add (breakfast|lunch).* on ${on}$`) });
  const row = (slot: string, on: string) =>
    screen.getByRole("button", { name: new RegExp(`^${slot} on ${on}:`) });
  const popup = () => screen.getByRole("dialog");

  it("offers both on every day, and counts neither as missing", () => {
    renderPlan({ meals });

    expect(screen.getAllByRole("button", { name: /^Add breakfast or lunch on / })).toHaveLength(7);
    expect(screen.getByText("of 7 nights planned").parentElement).toHaveTextContent("0 of 7");
  });

  it("plans a breakfast for one with a few letters and Enter, then asks for the rest", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ meals });

    await user.click(add("Monday"));
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());
    await user.keyboard("oats{Enter}");

    // One serving, not the two the recipe makes; and one save, with the
    // dinners left as they were.
    expect(extrasSaved(props.onSave)).toEqual([breakfast("Monday")]);
    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(lastSaved(props.onSave).Tuesday.slot).toBe("dinner");
    // On the details as a whole: the same Enter must not press a button.
    expect(
      within(popup()).getByRole("group", { name: "Overnight Oats, breakfast on Monday" }),
    ).toHaveFocus();
    expect(row("Breakfast", "Monday")).toHaveAccessibleName(
      "Breakfast on Monday: Overnight Oats for 1",
    );
  });

  it("plans a lunch when lunch is chosen, and then offers only breakfast", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ meals });

    await user.click(add("Friday"));
    await user.click(within(popup()).getByRole("button", { name: "Lunch" }));
    await user.click(screen.getByRole("option", { name: "Soup" }));
    await user.click(within(popup()).getByRole("button", { name: "Done" }));

    expect(extrasSaved(props.onSave)).toEqual([
      { day: "Friday", slot: "lunch", meal_id: 6, servings: 1 },
    ]);
    expect(add("Friday")).toHaveAccessibleName("Add breakfast on Friday");
    await waitFor(() => expect(row("Lunch", "Friday")).toHaveFocus());
  });

  it("starts at the servings the week's other breakfasts have", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ meals, plan: [breakfast("Monday", 5, 3)] });

    await user.click(add("Tuesday"));
    await user.click(await screen.findByRole("option", { name: /^Soup/ }));

    expect(extrasSaved(props.onSave)).toContainEqual(breakfast("Tuesday", 6, 3));
  });

  it("repeats on every weekday, leaving a day with something else alone, as one Undo", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({
      meals,
      plan: [breakfast("Monday", 5, 2), breakfast("Wednesday", 6)],
    });

    await user.click(row("Breakfast", "Monday"));
    expect(
      within(popup()).getByRole("button", { name: "Wednesday, which has Soup" }),
    ).toBeDisabled();
    await user.click(within(popup()).getByRole("button", { name: "Every weekday" }));

    expect(extrasSaved(props.onSave)).toEqual([
      breakfast("Monday", 5, 2),
      breakfast("Tuesday", 5, 2),
      breakfast("Wednesday", 6),
      breakfast("Thursday", 5, 2),
      breakfast("Friday", 5, 2),
    ]);
    expect(popup()).toHaveTextContent("8 servings this week");

    await user.click(
      screen.getByRole("button", { name: "Undo Overnight Oats for breakfast on 3 more days", hidden: true }),
    );
    // The server leaves alone what a save does not mention, so the days
    // that went are named, and cleared.
    expect(extrasSaved(props.onSave)).toEqual([
      breakfast("Monday", 5, 2),
      breakfast("Tuesday", null),
      breakfast("Wednesday", 6),
      breakfast("Thursday", null),
      breakfast("Friday", null),
    ]);
  });

  it("turns a repeated day off again", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ meals, plan: [breakfast("Monday"), breakfast("Sunday")] });

    await user.click(row("Breakfast", "Monday"));
    const sunday = within(popup()).getByRole("button", { name: "Sunday" });
    expect(sunday).toHaveAttribute("aria-pressed", "true");
    await user.click(sunday);

    expect(extrasSaved(props.onSave)).toContainEqual(breakfast("Sunday", null));
    expect(sunday).toHaveAttribute("aria-pressed", "false");
  });

  it("changes how many are eating, and the meal, and removes it", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ meals, plan: [breakfast("Monday")] });

    await user.click(row("Breakfast", "Monday"));
    await user.click(
      within(popup()).getByRole("button", { name: "More servings for breakfast on Monday" }),
    );
    expect(extrasSaved(props.onSave)).toEqual([breakfast("Monday", 5, 2)]);

    await user.click(within(popup()).getByRole("button", { name: "Change" }));
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());
    await user.keyboard("soup{Enter}");
    // For as many as before.
    expect(extrasSaved(props.onSave)).toEqual([breakfast("Monday", 6, 2)]);

    await user.click(within(popup()).getByRole("button", { name: "Remove" }));
    expect(extrasSaved(props.onSave)).toEqual([breakfast("Monday", null)]);
    await waitFor(() => expect(add("Monday")).toHaveFocus());
  });

  it("adds a built-in idea and plans it in one go", async () => {
    const user = userEvent.setup();
    const porridge = makeMeal({ id: 9, name: "Porridge", servings: 1 });
    const { props, rerender } = renderPlan({
      meals,
      templates: [makeTemplate({ name: "Porridge", good_for: ["breakfast"] })],
    });
    props.onAddFromTemplate.mockImplementation(async () => {
      rerender(<WeeklyPlanTab {...props} state={{ ...props.state, meals: [...meals, porridge] }} />);
      return porridge;
    });

    await user.click(add("Monday"));
    const ideas = await screen.findByRole("group", { name: "Ideas" });
    await user.click(within(ideas).getByRole("option", { name: /^Porridge/ }));

    expect(props.onAddFromTemplate).toHaveBeenCalledWith("Porridge");
    await waitFor(() => expect(extrasSaved(props.onSave)).toEqual([breakfast("Monday", 9)]));
    expect(
      await within(popup()).findByRole("group", { name: "Porridge, breakfast on Monday" }),
    ).toBeInTheDocument();
  });

  it("stays on the search when a meal could not be made", async () => {
    const user = userEvent.setup();
    const { props } = renderPlan({ meals });

    await user.click(add("Monday"));
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());
    await user.keyboard("Congee");
    await user.click(await screen.findByRole("option", { name: /New meal “Congee”/ }));

    expect(props.onCreateMeal).toHaveBeenCalledWith("Congee", 1);
    expect(props.onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("closes when the button that opened it is pressed again", async () => {
    const user = userEvent.setup();
    renderPlan({ meals });

    await user.click(add("Monday"));
    expect(popup()).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add breakfast or lunch on Monday", hidden: true }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("undoing a copy of last week takes away the lunches it brought", async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderPlan({ meals });
    props.onCopyPrevious.mockImplementation(async () => {
      const days = [breakfast("Monday")];
      rerender(<WeeklyPlanTab {...props} state={{ ...props.state, plan: days }} />);
      return { week_start: WEEK, days };
    });

    await user.click(screen.getByRole("button", { name: /copy last week/i }));
    await user.click(await screen.findByRole("button", { name: "Undo copying last week" }));

    expect(extrasSaved(props.onSave)).toEqual([breakfast("Monday", null)]);
  });

  it("does not offer to fill dinners when only breakfasts are left", () => {
    renderPlan({ meals: [oats], meal_times: [{ meal_id: 5, good_for: ["breakfast"] }] });

    expect(screen.queryByRole("button", { name: /^Fill / })).toBeNull();
  });
});

describe("following the server", () => {
  it("shows a plan that changed elsewhere", () => {
    const { props, rerender } = renderPlan();

    rerender(
      <WeeklyPlanTab
        {...props}
        state={makeState({
          week_start: WEEK,
          meals: [spaghetti, tacos, curry],
          plan: [{ day: "Friday", slot: "dinner", meal_id: 2, servings: 2 }],
        })}
      />,
    );

    expect(picker("Friday")).toHaveAccessibleName("Friday: Tacos");
  });
});

describe("arriving from a link to a day", () => {
  it("opens that day's search, once: the day leaves the address", async () => {
    window.history.replaceState(null, "", `/plan?week=${WEEK}&day=Thursday`);
    const user = userEvent.setup();
    const { props } = renderPlan();

    const search = await screen.findByRole("combobox", { name: "Search meals" });
    await waitFor(() => expect(search).toHaveFocus());
    expect(screen.getByRole("dialog", { name: "Choose a meal for Thursday" })).toBeInTheDocument();
    // A refresh or Back should not open it again; the week stays.
    expect(window.location.search).toBe(`?week=${WEEK}`);

    await user.keyboard("cur{Enter}");
    expect(lastSaved(props.onSave).Thursday).toMatchObject({ meal_id: 3 });
  });

  it("ignores a day that is not one", () => {
    window.history.replaceState(null, "", "/plan?day=Caturday");
    renderPlan();

    expect(screen.queryByRole("combobox", { name: "Search meals" })).not.toBeInTheDocument();
  });
});
