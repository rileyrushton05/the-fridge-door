import { Plus, X } from "lucide-react";
import { type ReactNode, useRef } from "react";

import type { Day, DayAssignment, Meal } from "@/api/types";
import { MealAvatar } from "@/components/meals/MealAvatar";
import { Button } from "@/components/ui/button";
import type { ChoiceGroup } from "@/lib/mealTimes";
import { cn } from "@/lib/utils";

import { DAY_EDGE } from "./days";
import { MealPicker } from "./MealPicker";
import { ServingsStepper } from "./ServingsStepper";

/**
 * One day: its dinner, how many it serves, and a way to clear it. The whole
 * meal area is the target for choosing a meal, empty or not. Breakfast and
 * lunch, being optional, sit below it (`extras`).
 */
export function DayCard({
  day,
  date,
  today,
  assignment,
  meal,
  choices,
  onPick,
  onCreate,
  onServings,
  onClear,
  openOnArrival = false,
  extras,
}: {
  day: Day;
  /** Day of the month, e.g. 16. */
  date: number;
  today: boolean;
  assignment: DayAssignment;
  meal: Meal | null;
  choices: (query: string) => ChoiceGroup[];
  onPick: (meal: Meal) => void;
  onCreate: (name: string) => void;
  onServings: (servings: number) => void;
  onClear: () => void;
  /** Open the meal search straight away: the link here was for this day. */
  openOnArrival?: boolean;
  extras: ReactNode;
}) {
  const picker = useRef<HTMLButtonElement>(null);
  const servings = assignment.servings ?? meal?.servings ?? 1;

  return (
    <li
      aria-label={day}
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-t-4 bg-card p-3 sm:min-h-36",
        meal ? DAY_EDGE[day] : "border-dashed border-t-border bg-card/50",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wider uppercase">
          <span className={meal ? "text-foreground" : "text-muted-foreground"}>
            {day.slice(0, 3)}
          </span>{" "}
          <span className="font-normal text-muted-foreground tabular-nums">{date}</span>
          {today && (
            <span className="ml-1.5 rounded-full bg-primary-subtle px-1.5 py-0.5 text-[10px] tracking-normal text-primary-subtle-foreground normal-case">
              Today
            </span>
          )}
        </p>
        {meal && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Clear ${day}`}
            onClick={() => {
              // This button goes with the meal; the day's next step stays.
              picker.current?.focus();
              onClear();
            }}
            className="-mr-1 text-muted-foreground"
          >
            <X aria-hidden />
          </Button>
        )}
      </div>

      <MealPicker
        choices={choices}
        current={meal}
        title={`Choose a meal for ${day}`}
        triggerRef={picker}
        onPick={onPick}
        onCreate={onCreate}
        defaultOpen={openOnArrival}
      >
        {/* Named by what it shows, after the day: "Monday: Tacos". */}
        {() => (
          <>
            <span className="sr-only">{day}:</span>{" "}
            {meal ? (
              <>
                <MealAvatar meal={meal} />
                <span className="min-w-0 flex-1 text-sm leading-snug font-medium">
                  {meal.name}
                </span>
              </>
            ) : (
              <span className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed py-3 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground">
                <Plus aria-hidden className="size-4" />
                Add a meal
              </span>
            )}
          </>
        )}
      </MealPicker>

      {meal && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Serves</span>
          <ServingsStepper servings={servings} of={`on ${day}`} onChange={onServings} />
        </div>
      )}

      {extras}
    </li>
  );
}
