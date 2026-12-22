import { Combobox } from "@base-ui/react/combobox";
import { Plus } from "lucide-react";
import { type Ref, useState } from "react";

import type { Meal, MealTemplate } from "@/api/types";
import { MealAvatar } from "@/components/meals/MealAvatar";
import type { Choice, ChoiceGroup } from "@/lib/mealTimes";

const label = (item: Choice) =>
  item.kind === "meal" ? item.meal.name : item.kind === "idea" ? item.template.name : item.name;
const key = (item: Choice) =>
  item.kind === "meal"
    ? `meal:${item.meal.id}`
    : item.kind === "idea"
      ? `idea:${item.template.name}`
      : "create";

const ROW =
  "flex cursor-default gap-2.5 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-muted";

/**
 * Choose a meal by typing a few letters. Anything typed that is not a meal
 * yet can be created right here, without leaving the plan.
 *
 * Forgets what was typed when it goes, so it belongs inside something that
 * opens and closes.
 */
export function MealSearch({
  choices,
  current,
  onPick,
  onIdea,
  onCreate,
  inputRef,
}: {
  choices: (query: string) => ChoiceGroup[];
  current: Meal | null;
  onPick: (meal: Meal) => void;
  /** A built-in meal to add and plan. Only where `choices` offers any. */
  onIdea?: (template: MealTemplate) => void;
  onCreate: (name: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [query, setQuery] = useState("");

  const all = choices("");
  const typed = query.trim();
  const matching = typed ? choices(typed) : all;
  const exact = matching.some((group) =>
    group.items.some((item) => label(item).toLowerCase() === typed.toLowerCase()),
  );
  const shown: ChoiceGroup[] =
    typed && !exact
      ? [...matching, { label: null, items: [{ kind: "create", name: typed }] }]
      : matching;
  const empty = all.every((group) => group.items.length === 0);

  return (
    <Combobox.Root<Choice>
      inline
      open
      items={all}
      filteredItems={shown as never}
      value={current ? { kind: "meal", meal: current, thisWeek: true } : null}
      onValueChange={(item) => {
        if (!item) return;
        if (item.kind === "create") onCreate(item.name);
        else if (item.kind === "idea") onIdea?.(item.template);
        else onPick(item.meal);
      }}
      inputValue={query}
      onInputValueChange={setQuery}
      itemToStringLabel={label}
      isItemEqualToValue={(a, b) => key(a) === key(b)}
      autoHighlight
    >
      <div className="border-b p-2">
        <Combobox.Input
          ref={inputRef}
          aria-label="Search meals"
          placeholder={empty ? "Type a meal's name" : "Search meals, or type a new one"}
          className="h-9 w-full rounded-md bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <Combobox.Empty>
        <p className="px-3 py-4 text-sm text-muted-foreground">
          Type a name to create your first meal.
        </p>
      </Combobox.Empty>
      <Combobox.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 empty:p-0">
        {(group: ChoiceGroup) => (
          <Combobox.Group key={group.label ?? group.items[0]?.kind ?? "none"} items={group.items}>
            {group.label && (
              <Combobox.GroupLabel className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                {group.label}
              </Combobox.GroupLabel>
            )}
            <Combobox.Collection>
              {(item: Choice) => <Row key={key(item)} item={item} />}
            </Combobox.Collection>
          </Combobox.Group>
        )}
      </Combobox.List>
    </Combobox.Root>
  );
}

function Row({ item }: { item: Choice }) {
  if (item.kind === "meal") {
    return (
      <Combobox.Item value={item} className={`${ROW} items-center data-selected:font-medium`}>
        <MealAvatar meal={item.meal} size="sm" />
        <span className="min-w-0 flex-1 truncate">{item.meal.name}</span>
        {item.thisWeek && (
          <span className="shrink-0 text-xs text-muted-foreground">This week</span>
        )}
      </Combobox.Item>
    );
  }
  return (
    <Combobox.Item value={item} className={`${ROW} items-start`}>
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-subtle text-primary-subtle-foreground">
        <Plus aria-hidden className="size-3.5" />
      </span>
      {item.kind === "idea" ? (
        <span className="min-w-0">
          <span className="block">{item.template.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {item.template.ingredients.map((i) => i.name).join(", ")}
          </span>
        </span>
      ) : (
        <span className="min-w-0">
          <span className="block">
            New meal “<span className="font-medium">{item.name}</span>”
          </span>
          <span className="block text-xs text-muted-foreground">
            Add its ingredients on the Meals page
          </span>
        </span>
      )}
    </Combobox.Item>
  );
}
