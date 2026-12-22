import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

const MAX_SERVINGS = 99;

/** One fewer, how many, one more. */
export function ServingsStepper({
  servings,
  of,
  onChange,
}: {
  servings: number;
  /** What the servings are for, for screen readers: "on Monday". */
  of: string;
  onChange: (servings: number) => void;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Servings ${of}`}>
      <Button
        variant="outline"
        size="icon-xs"
        aria-label={`Fewer servings ${of}`}
        disabled={servings <= 1}
        onClick={() => onChange(servings - 1)}
      >
        <Minus aria-hidden />
      </Button>
      <output aria-live="polite" className="w-6 text-center text-sm font-medium tabular-nums">
        {servings}
      </output>
      <Button
        variant="outline"
        size="icon-xs"
        aria-label={`More servings ${of}`}
        disabled={servings >= MAX_SERVINGS}
        onClick={() => onChange(servings + 1)}
      >
        <Plus aria-hidden />
      </Button>
    </div>
  );
}
