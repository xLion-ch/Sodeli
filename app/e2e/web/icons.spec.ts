import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("gives a page one of the app's icons in a colour, changes its colour, and removes it", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Dinner");

  // Without one, the page's symbol on a plain tile picks one.
  await page.getByRole("button", { name: "Add icon" }).click();
  await page.getByRole("radio", { name: "Colour orange" }).click();
  await page.getByRole("button", { name: "Icon pizza" }).click();
  await expect(page.getByRole("button", { name: "Change icon" }).locator("[data-page-icon]")).toHaveAttribute(
    "data-page-icon",
    "icon:pizza:orange",
  );
  await expect(page.locator("[data-page] [data-page-icon]")).toHaveAttribute("data-page-icon", "icon:pizza:orange");

  // A colour picked while it has an icon changes it at once.
  await page.getByRole("button", { name: "Change icon" }).click();
  await page.getByRole("radio", { name: "Colour blue" }).click();
  await expect(page.locator("[data-page] [data-page-icon]")).toHaveAttribute("data-page-icon", "icon:pizza:blue");
  await page.keyboard.press("Escape");

  // Kept on the device.
  await page.reload();
  await expect(page.locator("[data-page] [data-page-icon]")).toHaveAttribute("data-page-icon", "icon:pizza:blue");

  await page.getByRole("button", { name: "Change icon" }).click();
  await page.getByRole("button", { name: "Remove icon" }).click();
  await expect(page.getByRole("button", { name: "Add icon" })).toBeVisible();
  await expect(page.locator("[data-page] [data-page-icon]")).toHaveCount(0);
});
