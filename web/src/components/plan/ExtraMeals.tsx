import { Popover } from "@base-ui/react/popover";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { DAYS, type Day, type Meal, type MealSlot, type MealTemplate } from "@/api/types";
import { AppLink } from "@/components/AppLink";
import { MealAvatar } from "@/components/meals/MealAvatar";
import { Button } from "@/components/ui/button";
import type { useAutoSavedPlan } from "@/hooks/useAutoSavedPlan";
import type { ChoiceGroup } from "@/lib/mealTimes";
import { cn } from "@/lib/utils";

import { POPUP } from "./MealPicker";
import { MealSearch } from "./MealSearch";
import { ServingsStepper } from "./ServingsStepper";

type ExtraSlot = Exclude<MealSlot, "dinner">;
const SLOTS: readonly ExtraSlot[] = ["breakfast", "lunch"];
const NAMES: Record<ExtraSlot, string> = { breakfast: "Breakfast", lunch: "Lunch" };
const WEEKDAYS = DAYS.slice(0, 5);

interface View {
  slot: ExtraSlot;
  /** Choosing a meal; or, once there is one, who it is for and when. */
  step: "choose" | "details";
  /** Opened from "Add", so which meal of the day is still to be said. */
  adding: boolean;
}

/**
 * A day's breakfast and lunch, under its dinner. Both are optional: a day
 * without them shows only a quiet way to add one, and is not unfinished.
 *
 * One popup does it all. Choosing a meal saves it, and the same popup then
 * asks the two things that differ from a dinner: how many are eating, and
 * which other days have the same.
 */
export function ExtraMeals({
  day,
  plan,
  mealsById,
  choices,
  onCreate,
  onIdea,
}: {
  day: Day;
  plan: ReturnType<typeof useAutoSavedPlan>;
  mealsById: ReadonlyMap<number, Meal>;
  choices: (slot: MealSlot, query: string) => ChoiceGroup[];
  /** Make a meal, or null if that failed (which is reported elsewhere). */
  onCreate: (name: string) => Promise<Meal | null>;
  onIdea: (template: MealTemplate) => Promise<Meal | null>;
}) {
  const [open, setOpen] = useState(false);
  // Kept after closing, so the popup does not empty while it fades out.
  const [view, setView] = useState<View>({ slot: "breakfast", step: "choose", adding: true });
  const [creating, setCreating] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const details = useRef<HTMLDivElement>(null);

  const mealAt = (slot: ExtraSlot, on: Day = day): Meal | null =>
    mealsById.get(plan.draft[on][slot]?.meal_id ?? -1) ?? null;
  const free = SLOTS.filter((slot) => !mealAt(slot));
  const meal = mealAt(view.slot);
  const step = meal ? view.step : "choose";

  const show = (next: View) => {
    // The button that opened the popup closes it again.
    if (open && next.adding === view.adding && (next.adding || next.slot === view.slot)) {
      setOpen(false);
      return;
    }
    setView(next);
    setOpen(true);
  };

  // Moving between the two steps takes what had focus away, so focus goes
  // to the new step: to the whole of the details, never to a button, which
  // the Enter that chose the meal would then press.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    if (!open) return;
    if (step === "details") details.current?.focus();
    else search.current?.focus();
  }, [step, open]);

  const choose = (chosen: Meal) => {
    if (chosen.id !== meal?.id) plan.pick(day, chosen, view.slot);
    setView({ ...view, step: "details" });
  };
  const make = async (making: Promise<Meal | null>) => {
    setCreating(true);
    const made = await making;
    setCreating(false);
    if (made) choose(made);
  };

  return (
    <div ref={area} className="mt-auto space-y-0.5 border-t pt-2">
      {SLOTS.map((slot) => {
        const planned = mealAt(slot);
        const servings = plan.draft[day][slot]?.servings ?? 1;
        return (
          planned && (
            <button
              key={slot}
              type="button"
              data-extra={slot}
              aria-haspopup="dialog"
              aria-expanded={open && !view.adding && view.slot === slot}
              onClick={() => show({ slot, step: "details", adding: false })}
              className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-lg px-1.5 py-1 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MealAvatar meal={planned} size="sm" />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="block text-xs text-muted-foreground">
                  {NAMES[slot]} <span className="sr-only">on {day}:</span>
                </span>{" "}
                {planned.name}
              </span>{" "}
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                <span aria-hidden>×{servings}</span>
                <span className="sr-only">for {servings}</span>
              </span>
            </button>
          )
        );
      })}

      {free.length > 0 && (
        <button
          type="button"
          data-extra="add"
          aria-haspopup="dialog"
          aria-expanded={open && view.adding}
          onClick={() => show({ slot: free[0], step: "choose", adding: true })}
          className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-left text-xs text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus aria-hidden className="size-3.5 shrink-0" />
          <span>
            Add {free.join(" or ")} <span className="sr-only">on {day}</span>
          </span>
        </button>
      )}

      <Popover.Root
        open={open}
        onOpenChange={(next, event) => {
          // A press on one of the buttons above is left to that button:
          // closing here first would make it open what it meant to close.
          const target = event.event.target;
          if (
            event.reason === "outside-press" &&
            target instanceof Element &&
            area.current?.contains(target.closest("[data-extra]"))
          ) {
            event.cancel();
            return;
          }
          setOpen(next);
        }}
      >
        <Popover.Portal>
          <Popover.Positioner anchor={area} align="start" sideOffset={6} className="z-50">
            <Popover.Popup
              aria-label={
                step === "details"
                  ? `${NAMES[view.slot]} on ${day}`
                  : `Choose ${view.slot} for ${day}`
              }
              className={POPUP}
              // On touch the popup itself takes focus while choosing, so the
              // keyboard does not cover the list.
              initialFocus={(type) =>
                step === "details" ? details.current : type === "touch" ? true : search.current
              }
              // To the meal just planned, or to "Add" if there is none.
              finalFocus={() =>
                area.current?.querySelector<HTMLElement>(`[data-extra="${view.slot}"]`) ??
                area.current?.querySelector<HTMLElement>('[data-extra="add"]') ??
                true
              }
            >
              {step === "details" && meal ? (
                <Details
                  ref={details}
                  day={day}
                  slot={view.slot}
                  meal={meal}
                  plan={plan}
                  mealAt={(on) => mealAt(view.slot, on)}
                  onChange={() => setView({ ...view, step: "choose", adding: false })}
                  onRemove={() => {
                    setOpen(false);
                    plan.clear(day, view.slot);
                  }}
                  onDone={() => setOpen(false)}
                />
              ) : (
                <div inert={creating} aria-busy={creating} className={cn(creating && "opacity-60")}>
                  {view.adding && free.length > 1 && (
                    <div
                      role="group"
                      aria-label="Which meal"
                      className="m-2 mb-0 grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1"
                    >
                      {free.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          aria-pressed={slot === view.slot}
                          onClick={() => setView({ ...view, slot })}
                          className="rounded-md py-1 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
                        >
                          {NAMES[slot]}
                        </button>
                      ))}
                    </div>
                  )}
                  <MealSearch
                    inputRef={search}
                    choices={(query) => choices(view.slot, query)}
                    current={meal}
                    onPick={choose}
                    onIdea={(template) => void make(onIdea(template))}
                    onCreate={(name) => void make(onCreate(name))}
                  />
                </div>
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

/** A planned breakfast or lunch: how many are eating, and which days. */
function Details({
  ref,
  day,
  slot,
  meal,
  plan,
  mealAt,
  onChange,
  onRemove,
  onDone,
}: {
  ref: React.Ref<HTMLDivElement>;
  day: Day;
  slot: ExtraSlot;
  meal: Meal;
  plan: ReturnType<typeof useAutoSavedPlan>;
  /** What is planned for this meal of the day on another day. */
  mealAt: (day: Day) => Meal | null;
  onChange: () => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const servingsOn = (on: Day) => plan.draft[on][slot]?.servings ?? 1;
  const servings = servingsOn(day);
  const total = DAYS.filter((on) => mealAt(on)?.id === meal.id).reduce(
    (sum, on) => sum + servingsOn(on),
    0,
  );

  /** Have it on more days too, for as many people, leaving alone any day
   *  that has something else. */
  const repeat = (days: readonly Day[]) => {
    const added = days.filter((on) => !mealAt(on));
    plan.set(
      added.map((on) => ({ day: on, slot, meal_id: meal.id, servings })),
      added.length === 1
        ? `${meal.name} for ${slot} on ${added[0]}`
        : `${meal.name} for ${slot} on ${added.length} more days`,
    );
  };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label={`${meal.name}, ${slot} on ${day}`}
      className="space-y-4 p-3 outline-none"
    >
      <div className="flex items-center gap-2.5">
        <MealAvatar meal={meal} />
        <p className="min-w-0 text-sm leading-snug font-medium">
          <span className="block text-xs font-normal text-muted-foreground">
            {day} {slot}
          </span>
          {meal.name}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 text-sm">
        <span>How many are eating?</span>
        <ServingsStepper
          servings={servings}
          of={`for ${slot} on ${day}`}
          onChange={(next) =>
            plan.set(
              [{ day, slot, meal_id: meal.id, servings: next }],
              `${next} servings for ${slot} on ${day}`,
            )
          }
        />
      </div>

      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span>Also have it on</span>
          <button
            type="button"
            onClick={() => repeat(WEEKDAYS)}
            className="rounded font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Every weekday
          </button>
        </div>
        <div role="group" aria-label="Also have it on" className="grid grid-cols-7 gap-1">
          {DAYS.map((on) => {
            const there = mealAt(on);
            const has = there?.id === meal.id;
            const taken = there !== null && !has;
            return (
              <button
                key={on}
                type="button"
                aria-pressed={has}
                title={taken ? `${on} has ${there.name}` : on}
                disabled={on === day || taken}
                onClick={() => (has ? plan.clear(on, slot) : repeat([on]))}
                className={cn(
                  "h-8 rounded-md border text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-popover",
                  has
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input hover:bg-muted",
                  taken && "border-dashed text-muted-foreground opacity-50",
                )}
              >
                <span aria-hidden>{on.slice(0, 2)}</span>
                <span className="sr-only">{taken ? `${on}, which has ${there.name}` : on}</span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {meal.ingredients.length > 0 ? (
          <>
            {total} serving{total === 1 ? "" : "s"} this week. The recipe makes {meal.servings}, and
            the grocery list buys for {total}.
          </>
        ) : (
          <>
            No ingredients yet, so nothing for it on the grocery list.{" "}
            <AppLink
              to="/meals"
              params={{ meal: String(meal.id) }}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Add its ingredients
            </AppLink>
          </>
        )}
      </p>

      <div className="flex items-center gap-1 border-t pt-3">
        <Button variant="ghost" size="sm" onClick={onChange}>
          Change
        </Button>
        <Button variant="ghost" size="sm" onClick={onRemove}>
          Remove
        </Button>
        <Button size="sm" onClick={onDone} className="ml-auto">
          Done
        </Button>
      </div>
    </div>
  );
}
