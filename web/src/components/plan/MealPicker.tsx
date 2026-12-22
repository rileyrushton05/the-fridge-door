import { Popover } from "@base-ui/react/popover";
import { type ReactNode, type Ref, useState } from "react";

import type { Meal } from "@/api/types";
import type { ChoiceGroup } from "@/lib/mealTimes";

import { MealSearch } from "./MealSearch";

/** The look of a popup that opens from a day: this search, and a planned
 *  breakfast's or lunch's details. */
export const POPUP =
  "w-72 max-w-[var(--available-width)] origin-[var(--transform-origin)] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg transition-[scale,opacity] duration-100 outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0";

/**
 * Choose a day's dinner: the day's card (or whatever `children` shows) is
 * the button, and the search opens under it.
 *
 * Base UI does the hard parts: the popover handles focus and Escape, and
 * the combobox inside it handles arrow keys, Enter and announcing all of it
 * to a screen reader.
 */
export function MealPicker({
  choices,
  current,
  title,
  triggerLabel,
  onPick,
  onCreate,
  defaultOpen = false,
  triggerClassName,
  triggerRef,
  children,
}: {
  /** The meals to choose from, given what has been typed (lib/mealTimes.ts). */
  choices: (query: string) => ChoiceGroup[];
  current: Meal | null;
  /** What the popup is for, for screen readers: "Choose a meal for Monday". */
  title: string;
  /** The trigger's name, where its content does not say enough on its own. */
  triggerLabel?: string;
  onPick: (meal: Meal) => void;
  onCreate: (name: string) => void;
  /** Open on arrival, as when a link from the home page names this day. */
  defaultOpen?: boolean;
  /** Replaces the trigger's own styling: the whole of a day card's meal area. */
  triggerClassName?: string;
  triggerRef?: Ref<HTMLButtonElement>;
  /** The trigger: the day's card content. */
  children: (props: { open: boolean }) => ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const close = () => setOpen(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {/* A plain button, not the combobox's own trigger: that one picks a
          meal as soon as a letter is typed on it, the way a native select
          does, and with saving as you go one stray key would plan a meal. */}
      <Popover.Trigger
        ref={triggerRef}
        aria-label={triggerLabel}
        className={
          triggerClassName ??
          "flex w-full min-w-0 items-center gap-2.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        }
      >
        {children({ open })}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={6} className="z-50">
          {/* Focus goes to the search box, except on touch, where the popup
              itself takes it so the keyboard does not cover the list. */}
          <Popover.Popup aria-label={title} className={POPUP}>
            <MealSearch
              choices={choices}
              current={current}
              onPick={(meal) => {
                close();
                if (meal.id !== current?.id) onPick(meal);
              }}
              onCreate={(name) => {
                close();
                onCreate(name);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
