/**
 * Every page, and the dialogs, menus and forms they open, checked with
 * axe-core (see axe.ts) at desktop and phone widths, in both themes.
 */

import type { Page } from "@playwright/test";

import { expectAccessible } from "./axe.ts";
import { expect, test } from "./fixtures.ts";
import {
  dayPicker,
  expectGuest,
  expectSignedInAs,
  goTo,
  mealRow,
  mealSearch,
  openAccountPage,
  saveRecoveryCode,
} from "./helpers.ts";

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

/** Close whatever is open, and wait until it has gone. */
async function escape(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog").or(page.getByRole("alertdialog")).or(page.getByRole("menu"))).toHaveCount(0);
}

for (const viewport of SIZES) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test("home, and choosing what to cook", async ({ page }) => {
      await page.goto("/");
      await expectGuest(page);
      await expect(page.getByRole("region", { name: "This is a sample week" })).toBeVisible();
      await expectAccessible(page, "home with the sample week notice");

      // Meals to suggest, and none planned.
      await page.getByRole("button", { name: "Next week" }).click();
      await expect(page.getByText("Or in one click")).toBeVisible();
      await page.getByRole("button", { name: /^Choose a meal for/ }).hover();
      await expectAccessible(page, "home for a week with nothing planned");
      await page.getByRole("button", { name: "Previous week" }).click();

      await page.getByRole("button", { name: "Start with an empty week" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Start with an empty week?" });
      await expect(confirm).toBeVisible();
      await expectAccessible(page, "confirming an empty week");

      await confirm.getByRole("button", { name: "Delete the samples" }).click();
      await expect(page.getByRole("button", { name: "Choose a meal for tonight" })).toBeFocused();
      await expectAccessible(page, "home with no meals at all");
    });

    test("the plan", async ({ page }) => {
      await page.goto("/plan");
      await expect(dayPicker(page, "Monday")).toBeVisible();
      await expectAccessible(page, "the plan");

      await dayPicker(page, "Monday").click();
      const search = mealSearch(page, "Monday");
      await expect(search.getByRole("option").first()).toBeVisible();
      await expectAccessible(page, "choosing a day's meal");
      await page.keyboard.type("Something new");
      await expectAccessible(page, "a meal search with no match");
      await escape(page);

      await page.getByRole("button", { name: "Add breakfast or lunch on Monday" }).click();
      const breakfast = page.getByRole("dialog", { name: "Choose breakfast for Monday" });
      await expect(breakfast.getByRole("group", { name: "Ideas" })).toBeVisible();
      await expectAccessible(page, "adding a breakfast");
      await breakfast.getByRole("option", { name: /^Porridge/ }).click();
      const details = page.getByRole("dialog", { name: "Breakfast on Monday" });
      await details.getByRole("button", { name: "Every weekday" }).click();
      await expectAccessible(page, "a breakfast's details");
      await escape(page);
      await expectAccessible(page, "the plan with breakfasts");

      await page.getByRole("button", { name: /^Fill \d+ empty days?$/ }).click();
      await expect(page.getByRole("button", { name: /^Undo / })).toBeVisible();
      await expectAccessible(page, "the plan after filling it");
    });

    test("meals and their ingredients", async ({ page }) => {
      await page.goto("/meals");
      await expect(mealRow(page, "Tacos")).toBeVisible();
      await expectAccessible(page, "the list of meals");

      await mealRow(page, "Tacos").getByRole("button").click();
      await expect(page.getByRole("heading", { level: 2, name: "Tacos" })).toBeVisible();
      await expectAccessible(page, "a meal");

      await page.getByRole("button", { name: "Edit Tacos details" }).click();
      await page.getByRole("button", { name: /^Edit (?!Tacos)/ }).first().click();
      await expectAccessible(page, "editing a meal and an ingredient");

      await page.getByRole("button", { name: "Delete Tacos" }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await expectAccessible(page, "confirming a meal's deletion");
      await escape(page);

      await page.getByRole("button", { name: "Paste a list" }).click();
      await page.getByLabel("Paste the ingredient list").fill("Ingredients\n2-3 garlic cloves\n500g mince");
      await expectAccessible(page, "pasting a list");
      await page.getByRole("button", { name: "Read 3 lines" }).click();
      await expect(page.getByLabel("Ingredient on line 1")).toBeVisible();
      await expectAccessible(page, "checking a pasted list");
    });

    test("a new meal, from a template or a recipe link", async ({ page }) => {
      await page.goto("/meals");
      await page.getByRole("button", { name: "New meal", exact: true }).click();
      await page.getByText("common meals, ingredients included").waitFor();
      await expectAccessible(page, "a new meal");

      await page.getByLabel("Recipe link").fill("http://127.0.0.1:4175/ragu.html");
      await page.getByRole("button", { name: "Import" }).click();
      await expect(page.getByRole("heading", { name: "Check the recipe" })).toBeVisible();
      await expectAccessible(page, "checking an imported recipe");
    });

    test("the grocery list", async ({ page }) => {
      await page.goto("/groceries");
      await expect(page.getByRole("checkbox").first()).toBeVisible();

      await page.getByRole("textbox", { name: "Add something else" }).fill("2 L milk");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await page.getByRole("button", { name: "More for Milk" }).click();
      const menu = page.getByRole("menu", { name: "More for Milk" });
      await expect(menu).toBeVisible();
      await expectAccessible(page, "an item's menu");
      await menu.getByRole("menuitem", { name: "Keep as a usual" }).click();
      await expect(menu).toBeHidden();
      await page.getByRole("button", { name: "More for Pasta" }).click();
      await page.getByRole("menuitem", { name: "Already have it" }).click();
      await page.getByRole("checkbox", { name: /^Beef Mince/ }).check();
      await expect(page.getByRole("region", { name: /^In the basket/ })).toBeVisible();
      await expect(page.getByRole("region", { name: /^Already have/ })).toBeVisible();
      await expectAccessible(page, "a list part way round the shop");

      await page.getByRole("button", { name: "Aisle order" }).click();
      await expect(page.getByRole("dialog", { name: "Aisle order" })).toBeVisible();
      await expectAccessible(page, "the aisle order");
      await escape(page);

      await page.getByRole("button", { name: /^My usuals/ }).click();
      await expect(page.getByRole("dialog", { name: "My usuals" })).toBeVisible();
      await expectAccessible(page, "the usuals");
      await escape(page);

      await page.getByRole("button", { name: "Next week" }).click();
      await expect(page.getByRole("button", { name: /^Add my usual/ })).toBeVisible();
      await expectAccessible(page, "a list for a week with nothing planned");
    });

    test("signing up, logging in and the account page", async ({ page }) => {
      await page.goto("/account");
      await expect(page.getByRole("heading", { name: "Guest session" })).toBeVisible();
      // Buttons change colour under the pointer, and must stay readable.
      await page.getByRole("button", { name: "Delete everything" }).hover();
      await expectAccessible(page, "a guest's account page");

      await page.getByRole("button", { name: "Guest Not signed in" }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await expectAccessible(page, "the account menu");
      await page.getByRole("menuitem", { name: "Log in" }).click();

      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Email").fill("nobody@example.com");
      await dialog.getByLabel("Password").fill("not the password");
      await dialog.locator("form").getByRole("button").click();
      await expect(dialog.getByRole("alert")).toBeVisible();
      await expectAccessible(page, "a failed login");
      await dialog.getByRole("button", { name: "Forgot your password?" }).click();
      await expect(dialog.getByLabel("Recovery code")).toBeVisible();
      await expectAccessible(page, "recovering an account");
      await escape(page);

      const email = `axe-${Math.random().toString(36).slice(2, 9)}@example.com`;
      await page.getByRole("button", { name: "Sign up to keep your meals" }).click();
      await dialog.getByLabel("Email").fill(email);
      await dialog.getByLabel("Password").fill("a long enough password");
      await expectAccessible(page, "signing up");
      await dialog.locator("form").getByRole("button").click();
      await expect(page.getByRole("alertdialog", { name: "Save your recovery code" })).toBeVisible();
      await expectAccessible(page, "the recovery code");
      await saveRecoveryCode(page);

      await expectSignedInAs(page, email);
      await openAccountPage(page);
      await expect(page.getByRole("heading", { name: "Your account", exact: true })).toBeVisible();
      await expectAccessible(page, "an account page");
      await page.getByRole("button", { name: "Delete account" }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await expectAccessible(page, "confirming an account's deletion");
    });

    test("privacy, and when the server is slow or out of reach", async ({ page }) => {
      await page.goto("/privacy");
      await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
      await expectAccessible(page, "privacy");

      await goTo(page, "This week");
      await expect(page.getByRole("region", { name: /^Tonight/ })).toBeVisible();
      await page.route("**/api/state**", (route) => route.abort("internetdisconnected"));
      await page.reload();
      await expect(page.getByText("Last visit's copy")).toBeVisible();
      await expectAccessible(page, "the last visit's copy, offline");

      await page.evaluate(() => localStorage.removeItem("fridge-door:last-visit"));
      await page.reload();
      await expect(page.getByText("Your planner didn't load")).toBeVisible();
      await expectAccessible(page, "nothing loaded");

      await page.unroute("**/api/state**");
      // Never answered: the page's outline stays up.
      await page.route("**/api/state**", () => undefined);
      await page.reload();
      await expect(page.getByText(/waking the server up/i)).toBeVisible();
      await expectAccessible(page, "a slow first load");
    });
  });
}
