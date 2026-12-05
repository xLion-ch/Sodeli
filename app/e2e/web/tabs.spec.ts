import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const urlBefore = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(urlBefore);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

function tabs(page: Page) {
  return page.getByRole("tablist", { name: "Open pages" }).getByRole("tab");
}

test("keeps the open pages as tabs in the header", async ({ page }) => {
  await setUpAdmin(page);
  await expect(tabs(page)).toHaveText(["Home"]);
  await expect(page.getByText("Sodeli", { exact: true })).toHaveCount(0);

  // The active tab follows navigation.
  await newPage(page, "Recipes");
  await newPage(page, "Travel");
  await expect(tabs(page)).toHaveText(["Travel"]);

  // Cmd/Ctrl-click opens a page in a tab of its own, right of the active one.
  await page
    .locator("[data-page]")
    .getByRole("link", { name: "Recipes" })
    .click({ modifiers: ["ControlOrMeta"] });
  await expect(tabs(page)).toHaveText(["Travel", "Recipes"]);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Recipes");
  await expect(page.getByRole("tab", { name: "Recipes" })).toHaveAttribute("aria-selected", "true");

  await page.getByRole("tab", { name: "Travel" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Travel");

  // A new tab starts at home; the tabs stay on reload.
  await page.getByRole("button", { name: "New tab" }).click();
  await expect(tabs(page)).toHaveText(["Travel", "Home", "Recipes"]);
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(tabs(page)).toHaveText(["Travel", "Home", "Recipes"]);

  // Closing the active tab shows the one right of it.
  await page.getByRole("button", { name: "Close Home" }).click();
  await expect(tabs(page)).toHaveText(["Travel", "Recipes"]);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Recipes");
  await page.getByRole("button", { name: "Close Recipes" }).click();
  await expect(tabs(page)).toHaveText(["Travel"]);
  await expect(page.getByRole("button", { name: "Close Travel" })).toHaveCount(0);
});

test("moves a tab by dragging it, and keeps the order", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes");
  await page.getByRole("button", { name: "New tab" }).click();
  await newPage(page, "Travel");
  await page.getByRole("button", { name: "New tab" }).click();
  await newPage(page, "Garden");
  await expect(tabs(page)).toHaveText(["Recipes", "Travel", "Garden"]);

  const tab = (title: string) => page.locator("[data-tab]").filter({ hasText: title });
  const box = (await tab("Garden").boundingBox())!;
  await tab("Recipes").dragTo(tab("Garden"), { targetPosition: { x: box.width - 4, y: box.height / 2 } });
  await expect(tabs(page)).toHaveText(["Travel", "Garden", "Recipes"]);
  await tab("Garden").dragTo(tab("Travel"), { targetPosition: { x: 4, y: 4 } });
  await expect(tabs(page)).toHaveText(["Garden", "Travel", "Recipes"]);
  await expect(tabs(page).nth(0)).toHaveAttribute("aria-selected", "true");

  await page.reload();
  await expect(tabs(page)).toHaveText(["Garden", "Travel", "Recipes"]);
});

test("moves a tab left and right from its menu, where dragging doesn't work", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes");
  await page.getByRole("button", { name: "New tab" }).click();
  await newPage(page, "Travel");
  await page.getByRole("button", { name: "New tab" }).click();
  await newPage(page, "Garden");
  const menu = page.locator("[data-context-menu]");
  const tab = (title: string) => page.locator("[data-tab]").filter({ hasText: title });

  await tab("Recipes").click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Move left" })).toBeDisabled();
  await menu.getByRole("menuitem", { name: "Move right" }).click();
  await expect(tabs(page)).toHaveText(["Travel", "Recipes", "Garden"]);

  await tab("Garden").click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Move right" })).toBeDisabled();
  await menu.getByRole("menuitem", { name: "Move left" }).click();
  await expect(tabs(page)).toHaveText(["Travel", "Garden", "Recipes"]);
  await expect(tab("Garden").getByRole("tab")).toHaveAttribute("aria-selected", "true");
});

test("shows a tab where it was scrolled to as it was left", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  await setUpAdmin(page);
  // Two long pages, each in a tab.
  for (const title of ["Long", "Other"]) {
    await newPage(page, title);
    await page.locator(".bn-editor").click();
    for (let line = 0; line < 60; line++) {
      await page.keyboard.type(`${title} line ${line}`);
      await page.keyboard.press("Enter");
    }
  }
  await page
    .locator("[data-page]")
    .getByRole("link", { name: "Long" })
    .click({ modifiers: ["ControlOrMeta"] });
  await expect(tabs(page)).toHaveText(["Other", "Long"]);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Long");

  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(500);
  const long = await page.evaluate<number>("Math.round(window.scrollY)");
  expect(long).toBeGreaterThan(500);

  await page.getByRole("tab", { name: "Other" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Other");
  // Scrolled by the reader, which ends going back to where it was.
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(500);
  const other = await page.evaluate<number>("Math.round(window.scrollY)");
  expect(other).toBeGreaterThan(0);
  expect(other).not.toBe(long);

  await page.getByRole("tab", { name: "Long" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Long");
  await expect.poll(() => page.evaluate<number>("Math.round(window.scrollY)")).toBe(long);
  await page.getByRole("tab", { name: "Other" }).click();
  await expect.poll(() => page.evaluate<number>("Math.round(window.scrollY)")).toBe(other);
});
