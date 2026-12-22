/** Breakfast and lunch: optional, repeated across days, and on the list. */

import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { dayPicker, goTo, openWeek } from "./helpers.ts";

const add = (page: Page, day: string) =>
  page.getByRole("button", { name: new RegExp(`^Add (breakfast|lunch).* on ${day}$`) });
const planned = (page: Page, slot: "Breakfast" | "Lunch") =>
  page.getByRole("button", { name: new RegExp(`^${slot} on \\w+day:`) });
const saved = (page: Page) =>
  page.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("/api/plan/"));

test("a breakfast for every weekday, by keyboard alone, and the shop for it", async ({ page }) => {
  await openWeek(page, "2026-03-02", "plan");

  await add(page, "Monday").focus();
  await page.keyboard.press("Enter");
  const choosing = page.getByRole("dialog", { name: "Choose breakfast for Monday" });
  await expect(choosing.getByRole("combobox", { name: "Search meals" })).toBeFocused();
  // A built-in meal this guest does not have yet: added and planned in one.
  await page.keyboard.type("porr");
  await expect(choosing.getByRole("option").first()).toContainText("Porridge");
  const first = saved(page);
  await page.keyboard.press("Enter");
  expect((await first).ok()).toBe(true);

  // The Enter that chose it must not have pressed anything after it.
  const details = page.getByRole("dialog", { name: "Breakfast on Monday" });
  await expect(details.getByRole("group", { name: "Porridge, breakfast on Monday" })).toBeFocused();
  await expect(details).toContainText("1 serving this week");

  await page.keyboard.press("Tab");
  await expect(details.getByRole("button", { name: "More servings for breakfast on Monday" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(details.getByRole("button", { name: "Every weekday" })).toBeFocused();
  const rest = saved(page);
  await page.keyboard.press("Enter");
  expect((await rest).ok()).toBe(true);
  await expect(details).toContainText("5 servings this week");
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Breakfast on Monday: Porridge for 1" })).toBeFocused();

  // Saved, and no dinner touched or counted.
  await page.reload();
  await expect(planned(page, "Breakfast")).toHaveCount(5);
  await expect(dayPicker(page, "Monday")).toHaveAccessibleName("Monday: Add a meal");
  await expect(page.getByText("of 7 nights planned").locator("..")).toContainText("0 of 7");

  // Five bowls at 50 g of oats.
  await goTo(page, "Groceries");
  await expect(page.getByRole("checkbox", { name: "Rolled Oats 250 g" })).toBeVisible();
});

test("a lunch suggests lunches, and copying a week brings it, until undone", async ({ page }) => {
  await openWeek(page, "2026-03-09", "plan");

  await add(page, "Tuesday").click();
  await page.getByRole("button", { name: "Lunch", exact: true }).click();
  const choosing = page.getByRole("dialog", { name: "Choose lunch for Tuesday" });
  const ideas = choosing.getByRole("group", { name: "Ideas" });
  await expect(ideas.getByRole("option").first()).toContainText("Ham and Cheese Toasties");
  await expect(ideas).not.toContainText("Eggs on Toast");
  const first = saved(page);
  await ideas.getByRole("option", { name: /^Ham and Cheese Toasties/ }).click();
  expect((await first).ok()).toBe(true);
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByLabel("Week starting")).toHaveValue("2026-03-16");
  await expect(planned(page, "Lunch")).toHaveCount(0);
  await page.getByRole("button", { name: "Copy last week" }).click();
  await expect(planned(page, "Lunch")).toHaveCount(1);

  const undone = saved(page);
  await page.getByRole("button", { name: "Undo copying last week" }).click();
  expect((await undone).ok()).toBe(true);
  await page.reload();
  await expect(dayPicker(page, "Tuesday")).toBeVisible();
  await expect(planned(page, "Lunch")).toHaveCount(0);
});
