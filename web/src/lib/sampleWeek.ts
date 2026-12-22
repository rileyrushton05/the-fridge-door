/**
 * Whether to say that what is on screen is a sample week.
 *
 * Noted when this browser starts a guest session, which comes with sample
 * meals (api/client.ts), and forgotten once the notice has been dismissed
 * or the samples cleared. It is about what this browser has been told, not
 * about the account, so it lives in localStorage like the theme. The week
 * is kept rather than a yes or no: next week is not the sample one.
 */

import { useSyncExternalStore } from "react";

export const SAMPLE_WEEK_STORAGE_KEY = "fridge-door:sample-week";

/** For a browser that blocks storage: lasts until the page closes. */
let remembered: string | null = null;
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return localStorage.getItem(SAMPLE_WEEK_STORAGE_KEY);
  } catch {
    return remembered;
  }
}

function write(monday: string | null): void {
  remembered = monday;
  try {
    if (monday === null) localStorage.removeItem(SAMPLE_WEEK_STORAGE_KEY);
    else localStorage.setItem(SAMPLE_WEEK_STORAGE_KEY, monday);
  } catch {
    // Storage blocked: `remembered` has it.
  }
  for (const listener of listeners) listener();
}

/** A guest has just been given a sample week, starting on this Monday. */
export const noteSampleWeek = (monday: string) => write(monday);

/** The person has seen the notice, or cleared the samples. */
export const forgetSampleWeek = () => write(null);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The Monday of the sample week still to be explained, or null. */
export const useSampleWeek = (): string | null => useSyncExternalStore(subscribe, read);
