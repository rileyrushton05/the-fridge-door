/**
 * The notice that a new guest's first week is a sample, and starting without
 * it. At desktop and phone widths; layout.spec.ts checks nothing overflows.
 */

import { expect, test } from "./fixtures.ts";
import { addMeal, expectGuest, goTo, mealRow, uniqueName } from "./helpers.ts";

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

for (const viewport of SIZES) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test("the notice can be dismissed, and stays dismissed", async ({ page }) => {
      await page.goto("/");
      const notice = page.getByRole("region", { name: "This is a sample week" });
      await expect(notice).toContainText("Only you can see this planner.");
      // Tonight's meal is still in view below it.
      const tonight = page.getByRole("region", { name: /^Tonight/ });
      await expect(tonight.getByText("Spaghetti Bolognese")).toBeInViewport();

      await notice.getByRole("button", { name: "Dismiss the sample week notice" }).click();
      await expect(notice).toHaveCount(0);

      await page.reload();
      await expectGuest(page);
      await expect(tonight).toContainText("Spaghetti Bolognese");
      await expect(notice).toHaveCount(0);
    });

    test("starting with an empty week keeps only the guest's own meals", async ({ page }) => {
      const mine = uniqueName("Laksa");
      await page.goto("/meals");
      await addMeal(page, mine);
      await goTo(page, "This week");

      await page.getByRole("button", { name: "Start with an empty week" }).click();
      const dialog = page.getByRole("alertdialog", { name: "Start with an empty week?" });
      await dialog.getByRole("button", { name: "Delete the samples" }).click();

      await expect(page.getByRole("region", { name: "This is a sample week" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: /^Nights planned/ })).toContainText("0of 7");
      // Ready to plan the first meal from the keyboard.
      await expect(page.getByRole("button", { name: "Choose a meal for tonight" })).toBeFocused();

      // Gone from the server too, not only from the page.
      await page.reload();
      await expect(page.getByRole("link", { name: /^Nights planned/ })).toContainText("0of 7");
      await goTo(page, "Meals");
      await expect(mealRow(page, mine)).toBeVisible();
      await expect(page.getByRole("article")).toHaveCount(1);
    });
  });
}
