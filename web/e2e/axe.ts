/**
 * Accessibility checks with axe-core, on the page as it is right now: open a
 * dialog or a form first, and that is what is checked.
 *
 * Automated rules find what can be computed (contrast, names, roles, ids,
 * landmarks), which is only part of accessibility. Whether the keyboard
 * reaches everything, and lands somewhere sensible, is for the flows to
 * test (keyboard.spec.ts), and whether the words make sense is for a person.
 */

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect } from "./fixtures.ts";

/** WCAG 2.2 up to level AA, and axe's own good practice (headings, landmarks). */
const STANDARD = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22a",
  "wcag22aa",
  "best-practice",
];

const THEMES = ["dark", "light"] as const;

/** Fades change the colours axe measures, so wait for the last to finish.
 * Spinners never do, and are left out. */
async function settled(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Two frames: a change made just now has started its transitions.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const ending = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => undefined));
    await Promise.all(ending);
  });
}

/** Whatever opens over the page. */
const POPUP = "[role=dialog], [role=alertdialog], [role=menu]";

/** Whether an element is behind something open. What shows of a button there
 * depends on where the popup's edge falls, so its size means nothing until
 * the popup closes. */
function behindPopup(page: Page, selector: string) {
  return page.evaluate(
    ([target, popup]) =>
      document.querySelector(popup) !== null && !document.querySelector(target)?.closest(popup),
    [selector, POPUP] as const,
  );
}

/**
 * Check what is on screen, in both themes. Every problem in a test is
 * reported, not only the first, each with the element and the reason.
 *
 * The themes differ only in colour, so the second is checked for contrast
 * alone. It is switched by the class the app itself sets (lib/theme.ts):
 * going through the button would close whatever is open.
 */
export async function expectAccessible(page: Page, where: string) {
  const started = await page.evaluate(() => document.documentElement.classList.contains("dark"));
  for (const [index, theme] of THEMES.entries()) {
    await page.evaluate(
      (dark) => document.documentElement.classList.toggle("dark", dark),
      theme === "dark",
    );
    await settled(page);
    const axe = new AxeBuilder({ page });
    if (index === 0) {
      axe.withTags(STANDARD);
      // An open menu sits outside the landmarks, at the end of the page, as
      // the menu pattern has it: focus moves in, and back when it closes.
      if (await page.getByRole("menu").count()) axe.disableRules("region");
    } else {
      axe.withRules("color-contrast");
    }
    const { violations } = await axe.analyze();
    const problems: string[] = [];
    for (const { id, nodes } of violations) {
      for (const node of nodes) {
        const target = node.target.join(" ");
        if (id === "target-size" && (await behindPopup(page, target))) continue;
        problems.push(`${id}: ${target}\n    ${node.failureSummary?.split("\n").slice(1).join(" ").trim()}`);
      }
    }
    expect.soft(problems, `${where}, ${theme} theme`).toEqual([]);
  }
  await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), started);
  await settled(page);
}
