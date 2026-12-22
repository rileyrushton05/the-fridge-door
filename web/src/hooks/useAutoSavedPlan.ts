import { useCallback, useEffect, useRef, useState } from "react";

import {
  DAYS,
  type Day,
  type DayAssignment,
  MEAL_SLOTS,
  type Meal,
  type MealSlot,
  type WeekPlan,
} from "@/api/types";

/** A day always has a dinner, planned or not; breakfast and lunch are there
 *  only once someone has added one. */
export type DayPlan = Partial<Record<MealSlot, DayAssignment>> & { dinner: DayAssignment };
export type Draft = Record<Day, DayPlan>;

export interface Change {
  /** The week as it was before, which Undo puts back. */
  before: Draft;
  /** What changed, for the Undo button: "Tacos on Tuesday". */
  label: string;
}

export type SaveStatus = "saved" | "saving" | "failed";

type Save = (weekStart: string, days: DayAssignment[]) => Promise<WeekPlan | null>;

/**
 * A week's plan that saves itself.
 *
 * Every change is shown at once and sent at once; there is no Save button
 * to forget. Changes made while a save is in flight are merged into one
 * follow-up save of the latest state, so a burst of clicks costs two
 * requests, not one per click, and requests can never land out of order.
 * Each save names its own week, so changing week mid-save cannot file a
 * plan under the wrong one.
 *
 * The last change can be undone (Undo saves the week as it was before). If
 * a save fails, the week goes back to what the server has.
 */
export function useAutoSavedPlan({
  weekStart,
  plan,
  save,
}: {
  weekStart: string;
  plan: readonly DayAssignment[];
  save: Save;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(plan));
  const [change, setChange] = useState<Change | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");

  // Follow the server: a new week, a copy, another tab's change arriving.
  // Not while saving, though, when the draft is newer than anything the
  // server has sent back yet. Adjusted during render rather than in an
  // effect, so a stale week never reaches the screen.
  const [seeded, setSeeded] = useState({ plan, weekStart });
  if (seeded.plan !== plan || seeded.weekStart !== weekStart) {
    const newWeek = seeded.weekStart !== weekStart;
    setSeeded({ plan, weekStart });
    if (newWeek || status !== "saving") setDraft(toDraft(plan));
    if (newWeek) setChange(null);
  }

  const queued = useRef<{ weekStart: string; days: DayAssignment[] } | null>(null);
  const running = useRef(false);
  const latestPlan = useRef(plan);
  useEffect(() => {
    latestPlan.current = plan;
  }, [plan]);

  const flush = useCallback(async () => {
    if (running.current) return; // the loop below will pick it up
    running.current = true;
    setStatus("saving");
    let ok = true;
    while (queued.current) {
      const job = queued.current;
      queued.current = null;
      if (!(await save(job.weekStart, job.days))) {
        ok = false;
        queued.current = null;
        break;
      }
    }
    running.current = false;
    setStatus(ok ? "saved" : "failed");
    if (!ok) {
      // Show what is really saved, not an edit that never arrived.
      setDraft(toDraft(latestPlan.current));
      setChange(null);
    }
  }, [save]);

  /** Show a new version of the week and save it. */
  const apply = (next: Draft, label: string | null) => {
    if (label) setChange({ before: draft, label });
    const complete = clearingWhatWent(draft, next);
    setDraft(complete);
    queued.current = {
      weekStart,
      days: DAYS.flatMap((day) => MEAL_SLOTS.flatMap((slot) => complete[day][slot] ?? [])),
    };
    void flush();
  };

  /** Change any number of meals as one change, with one Undo. */
  const set = (assignments: readonly DayAssignment[], label: string) => {
    if (assignments.length === 0) return;
    const next = { ...draft };
    for (const assignment of assignments) {
      next[assignment.day] = { ...next[assignment.day], [assignment.slot]: assignment };
    }
    apply(next, label);
  };

  /** How many to plan a meal for, where nobody has said yet. */
  const startingServings = (meal: Meal, slot: MealSlot): number => {
    // A dinner is cooked whole. A breakfast or a lunch is one person's
    // share of the recipe unless this week says otherwise: soup for four,
    // planned for four lunches, is one pot and not four.
    if (slot === "dinner") return meal.servings;
    const already = DAYS.map((day) => draft[day][slot]?.servings).find(Boolean);
    return already ?? 1;
  };

  return {
    draft,
    status,
    change,
    set,
    /** Plan a meal on a day, for dinner unless told otherwise. */
    pick: (day: Day, meal: Meal, slot: MealSlot = "dinner") =>
      set(
        [
          {
            day,
            slot,
            meal_id: meal.id,
            // A meal swapped for another keeps the servings it had.
            servings: draft[day][slot]?.servings ?? startingServings(meal, slot),
          },
        ],
        slot === "dinner" ? `${meal.name} on ${day}` : `${meal.name} for ${slot} on ${day}`,
      ),
    clear: (day: Day, slot: MealSlot = "dinner") =>
      set([cleared(day, slot)], slot === "dinner" ? `clearing ${day}` : `clearing ${day}'s ${slot}`),
    undo: () => {
      if (!change) return;
      apply(change.before, null);
      setChange(null);
    },
    /** Remember the week before a change made elsewhere (a copy), for Undo. */
    remember: (before: Draft, label: string) => setChange({ before, label }),
  };
}

export function toDraft(plan: readonly DayAssignment[]): Draft {
  const draft = Object.fromEntries(
    DAYS.map((day) => [day, { dinner: cleared(day, "dinner") }]),
  ) as Draft;
  for (const assignment of plan) draft[assignment.day][assignment.slot] = assignment;
  return draft;
}

const cleared = (day: Day, slot: MealSlot): DayAssignment => ({
  day,
  slot,
  meal_id: null,
  servings: null,
});

/**
 * `next`, with every breakfast and lunch `now` has and it does not marked
 * as cleared. The server leaves alone what a save does not mention, so
 * undoing an added lunch has to say that it is gone.
 */
function clearingWhatWent(now: Draft, next: Draft): Draft {
  return Object.fromEntries(
    DAYS.map((day) => {
      const gone = MEAL_SLOTS.filter((slot) => now[day][slot] && !next[day][slot]);
      return [
        day,
        { ...next[day], ...Object.fromEntries(gone.map((slot) => [slot, cleared(day, slot)])) },
      ];
    }),
  ) as Draft;
}
