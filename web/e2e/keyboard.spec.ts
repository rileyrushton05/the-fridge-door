/**
 * Using the app without a mouse: getting to the page quickly, never losing
 * your place, and always seeing where you are. What axe.ts cannot check.
 */

import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { dayPicker, mealRow } from "./helpers.ts";

const PHONE = { width: 390, height: 844 };

/** Press a control from the keyboard, as a person who tabbed to it would. */
async function press(page: Page, name: string | RegExp) {
  await page.getByRole("button", { name }).first().press("Enter");
}

test("the first Tab offers a way past the navigation", async ({ page }) => {
  await page.goto("/plan");
  await expect(dayPicker(page, "Monday")).toBeVisible();

  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");

  await expect(page.getByRole("main")).toBeFocused();
  await expect(page).toHaveURL(/\/plan$/);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Copy last week" })).toBeFocused();
});

test("changing the plan keeps your place", async ({ page }) => {
  await page.goto("/plan");
  const planned = page.getByRole("button", { name: /^Clear / }).first();
  const day = (await planned.getAttribute("aria-label"))!.replace("Clear ", "");
  await planned.press("Enter");
  await expect(dayPicker(page, day)).toHaveAccessibleName(`${day}: Add a meal`);
  await expect(dayPicker(page, day)).toBeFocused();

  // They are disabled while a change is saving.
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // The buttons that go once used leave focus on what they changed.
  const summary = page.getByRole("paragraph").filter({ hasText: "of 7 nights planned" });
  await press(page, /^Fill \d+ empty days$/);
  await expect(page.getByRole("button", { name: /^Undo filling/ })).toBeVisible();
  await expect(summary).toBeFocused();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await press(page, /^Undo filling/);
  await expect(page.getByRole("button", { name: /^Undo filling/ })).toHaveCount(0);
  await expect(summary).toBeFocused();
});

test("changing a meal's ingredients keeps your place", async ({ page }) => {
  await page.goto("/meals");
  await mealRow(page, "Pesto Pasta").getByRole("button").press("Enter");
  const rows = page.getByRole("button", { name: /^Edit (?!Pesto Pasta)/ });
  await expect(rows).toHaveCount(4);

  // Saved, or left alone: back on the row either way.
  await rows.first().press("Enter");
  await page.keyboard.type("250");
  await page.keyboard.press("Enter");
  await expect(rows.first()).toContainText("250");
  await expect(rows.first()).toBeFocused();
  await rows.first().press("Enter");
  await page.keyboard.press("Escape");
  await expect(rows.first()).toBeFocused();

  // Removed: on to the next, then the one before, then adding another.
  await press(page, /^Remove /);
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toBeFocused();
  await page.getByRole("button", { name: /^Remove / }).last().press("Enter");
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toBeFocused();
  await press(page, /^Remove /);
  await expect(rows).toHaveCount(1);
  await press(page, /^Remove /);
  await expect(rows).toHaveCount(0);
  await expect(page.getByLabel("Ingredient", { exact: true })).toBeFocused();
});

test("something needed after all is followed back to the list", async ({ page }) => {
  await page.goto("/groceries");
  for (const item of ["Pasta", "Rice"]) {
    await press(page, `More for ${item}`);
    const menu = page.getByRole("menu", { name: `More for ${item}` });
    await menu.getByRole("menuitem", { name: "Already have it" }).press("Enter");
    await expect(menu).toBeHidden();
  }
  await press(page, "Need it after all: Pasta");
  await expect(page.getByRole("checkbox", { name: /^Pasta / })).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("opening a meal moves to it, and leaving it goes back to the list", async ({ page }) => {
    await page.goto("/meals");
    const tacos = mealRow(page, "Tacos").getByRole("button");
    await tacos.press("Enter");
    await expect(page.getByRole("heading", { level: 2, name: "Tacos" })).toBeFocused();
    await press(page, "All meals");
    await expect(tacos).toBeFocused();

    await tacos.press("Enter");
    await press(page, "Delete Tacos");
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).press("Enter");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(tacos).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New meal" })).toBeFocused();
  });

  test("nothing in focus is hidden behind the page links", async ({ page }) => {
    // Rows close together all the way down, so some land where the links are.
    await page.goto("/groceries");
    await expect(page.getByRole("checkbox").first()).toBeVisible();
    await page.getByRole("main").focus();

    const covered: string[] = [];
    let visited = 0;
    for (;;) {
      await page.keyboard.press("Tab");
      const focus = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element?.closest("main")) return null;
        const links = document.querySelector("nav")!.getBoundingClientRect();
        const name = element.closest("li")?.textContent ?? element.textContent ?? "";
        return { name, covered: element.getBoundingClientRect().bottom > links.top };
      });
      if (!focus) break;
      visited++;
      if (focus.covered) covered.push(focus.name);
    }
    expect(visited).toBeGreaterThan(20);
    expect(covered).toEqual([]);
  });
});
