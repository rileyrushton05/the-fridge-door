/**
 * Keep the keyboard's place in a list when one of its rows is about to go.
 * Without this, focus goes with the row and the next Tab starts again from
 * the top of the page.
 *
 * Moves to the first button of the row after it, else of the one before,
 * else to `fallback`. Call it as the row is removed, not once it has been:
 * by then the person may have moved on, and focus would be taken from them.
 */
export function focusBeside(row: Element | null | undefined, fallback?: HTMLElement | null) {
  const beside = row?.nextElementSibling ?? row?.previousElementSibling;
  (beside?.querySelector<HTMLElement>("button") ?? fallback)?.focus();
}
