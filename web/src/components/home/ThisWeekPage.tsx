import { useEffect, useRef } from "react";

import type { AppState, Day, DayAssignment, GroceryLine, Meal, MealSlot, WeekPlan } from "@/api/types";
import { DAYS, MEAL_SLOTS } from "@/api/types";
import { useAutoSavedPlan } from "@/hooks/useAutoSavedPlan";
import { addDays, fromIso } from "@/lib/dates";
import { choicesFor, couldBe, knownTimes } from "@/lib/mealTimes";

import { type SampleActions, SampleNotice } from "./SampleNotice";
import { TonightCard } from "./TonightCard";
import { WeekStats } from "./WeekStats";
import { WeekStrip } from "./WeekStrip";

interface Props {
  state: AppState;
  /** Today, as an ISO date. */
  today: string;
  /** The week's grocery list, or null while it loads. */
  groceries: readonly GroceryLine[] | null;
  onSave: (weekStart: string, days: DayAssignment[]) => Promise<WeekPlan | null>;
  onCreateMeal: (name: string, servings: number) => Promise<Meal | null>;
  /** Set while this is a new guest's sample week, not yet explained. */
  sample?: SampleActions | null;
}

/**
 * Home: the answer to "what's for dinner?", then how the week is going and
 * what is left to do, each a click from doing it.
 *
 * In this week the focal day is today. In any other week, which is planned
 * ahead or looked back on rather than cooked from, it is the Monday.
 */
export function ThisWeekPage({ state, today, groceries, onSave, onCreateMeal, sample }: Props) {
  const plan = useAutoSavedPlan({ weekStart: state.week_start, plan: state.plan, save: onSave });
  const mealsById = new Map(state.meals.map((m) => [m.id, m]));
  const mealOn = (day: Day, slot: MealSlot = "dinner") =>
    mealsById.get(plan.draft[day][slot]?.meal_id ?? -1) ?? null;
  const servingsOn = (day: Day, slot: MealSlot = "dinner") =>
    plan.draft[day][slot]?.servings ?? mealOn(day, slot)?.servings ?? 0;

  const dates = DAYS.map((_, index) => addDays(state.week_start, index));
  const todayIndex = dates.indexOf(today);
  const focus = Math.max(todayIndex, 0);
  const day = DAYS[focus];

  const planned = new Set(DAYS.filter((d) => mealOn(d) !== null));
  const dinnerIds = new Set([...planned].map((d) => plan.draft[d].dinner.meal_id as number));
  // Everything to be eaten, not only the dinners: it is all on the list.
  const eaten = DAYS.flatMap((d) =>
    MEAL_SLOTS.flatMap((slot) => {
      const meal = mealOn(d, slot);
      return meal ? [{ id: meal.id, servings: servingsOn(d, slot) }] : [];
    }),
  );
  const servings = eaten.reduce((total, meal) => total + meal.servings, 0);
  const known = knownTimes(state.meal_times);

  // The notice takes the button that was pressed with it, so the keyboard
  // moves on to what comes next: choosing, or changing, tonight's meal. Only
  // then: the notice also goes when the week changes, and that is no reason
  // to move anyone's focus.
  const tonight = useRef<HTMLElement>(null);
  const closing = useRef(false);
  useEffect(() => {
    if (sample || !closing.current) return;
    closing.current = false;
    tonight.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [sample]);

  return (
    <div className="space-y-8">
      {sample && (
        <SampleNotice
          onDismiss={() => {
            closing.current = true;
            sample.onDismiss();
          }}
          onClear={async () => {
            closing.current = true;
            const cleared = await sample.onClear();
            if (!cleared) closing.current = false;
            return cleared;
          }}
        />
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <TonightCard
          ref={tonight}
          day={day}
          isToday={todayIndex !== -1}
          dateLabel={fromIso(dates[focus]).toLocaleDateString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
          })}
          meal={mealOn(day)}
          servings={servingsOn(day)}
          tomorrow={
            focus < DAYS.length - 1
              ? { day: DAYS[focus + 1], meal: mealOn(DAYS[focus + 1]) }
              : null
          }
          alsoToday={MEAL_SLOTS.flatMap((slot) => {
            const meal = slot === "dinner" ? null : mealOn(day, slot);
            return meal ? [{ slot, meal }] : [];
          })}
          hasMeals={state.meals.length > 0}
          suggestable={state.meals.filter((meal) => couldBe("dinner", meal, known))}
          plannedIds={dinnerIds}
          choices={(query) =>
            choicesFor({
              slot: "dinner",
              meals: state.meals,
              templates: state.templates,
              known,
              thisWeek: dinnerIds,
              query,
            })
          }
          onPick={(meal) => plan.pick(day, meal)}
          onCreate={async (name) => {
            const meal = await onCreateMeal(name, 4);
            if (meal) plan.pick(day, meal);
          }}
        />
        <WeekStats
          plannedDays={planned}
          servings={servings}
          mealCount={new Set(eaten.map((meal) => meal.id)).size}
          // Still to get: not yet in the basket, and not already at home.
          itemsToBuy={groceries ? groceries.filter((line) => line.state === null).length : null}
        />
      </div>

      <WeekStrip
        days={DAYS.map((d, index) => ({
          day: d,
          date: fromIso(dates[index]).getDate(),
          today: index === todayIndex,
          meal: mealOn(d),
        }))}
      />
    </div>
  );
}
