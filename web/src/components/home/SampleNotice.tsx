import { X } from "lucide-react";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export interface SampleActions {
  /** Hide the notice and keep the meals. */
  onDismiss: () => void;
  /** Remove the samples and hide the notice; false if that failed. */
  onClear: () => Promise<boolean>;
}

/**
 * Tells a new guest that the week on screen is a sample, made for them and
 * seen by no one else, and offers a way to start without it.
 */
export function SampleNotice({ onDismiss, onClear }: SampleActions) {
  const [asking, setAsking] = useState(false);
  const [clearing, setClearing] = useState(false);

  const clear = async () => {
    setClearing(true);
    const cleared = await onClear();
    // Cleared, the notice is gone. Failed, the page says why.
    if (!cleared) {
      setClearing(false);
      setAsking(false);
    }
  };

  return (
    <section
      aria-labelledby="sample-week"
      className="relative flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 pr-12 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:pr-14"
    >
      <div className="text-sm">
        <h2 id="sample-week" className="font-semibold">
          This is a sample week
        </h2>
        <p className="mt-0.5 text-muted-foreground">
          Change anything you like. Only you can see this planner.
        </p>
      </div>

      <AlertDialog open={asking} onOpenChange={(open) => !clearing && setAsking(open)}>
        <AlertDialogTrigger
          render={<Button variant="outline" className="-mr-8 shrink-0 sm:mr-0" />}
        >
          Start with an empty week
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start with an empty week?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the sample meals and takes them off your plan. Meals you've added, and
              samples whose recipe you've changed, stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={clearing} onClick={() => void clear()}>
              {clearing ? "Clearing…" : "Delete the samples"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Button
        variant="ghost"
        size="icon"
        aria-label="Dismiss the sample week notice"
        onClick={onDismiss}
        className="absolute top-2 right-2 text-muted-foreground sm:top-1/2 sm:-translate-y-1/2"
      >
        <X aria-hidden />
      </Button>
    </section>
  );
}
