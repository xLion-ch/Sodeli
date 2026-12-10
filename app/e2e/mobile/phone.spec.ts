import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

/**
 * A phone, as its profile describes it (playwright.config.ts): an iPhone on WebKit, a Pixel on Chromium. A few flows
 * through what's for phones: the sidebar, writing with the toolbar above the keyboard, moving a page, a database.
 */

test.beforeEach(() => resetDatabase());

test("opens the sidebar, writes a page with the toolbar, moves a page and opens a database", async ({ page }) => {
  await setUpAdmin(page);
  expect(await page.evaluate("Math.min(screen.width, screen.height)")).toBeLessThan(600);
  await expect(page.locator("html")).toHaveClass(/sodeli-phone/);
  const burger = page.getByRole("button", { name: "Show or hide the sidebar" });
  const title = page.getByRole("textbox", { name: "Title" });
  const tree = page.getByRole("tree", { name: "Personal" });

  // The sidebar, behind the burger, which closes as a page opens from it.
  await burger.tap();
  await page.getByRole("button", { name: "New page" }).tap();
  await expect(page).toHaveURL(/\/pages\//);
  await title.fill("Garden");

  // Writing, with the toolbar above the keyboard.
  const editor = page.locator(".bn-editor");
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await editor.tap();
  await expect(toolbar).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("Plums");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  await toolbar.getByRole("button", { name: "Bold" }).tap();
  await expect(editor.locator("strong")).toHaveText("Plums");
  // BlockNote's own toolbar doesn't come too: the page stays as wide as the screen.
  await expect(page.locator(".bn-formatting-toolbar")).toHaveCount(0);
  expect(await page.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
  await page.keyboard.press("ArrowRight");
  await toolbar.getByRole("button", { name: "Checkbox" }).tap();
  await expect(editor.locator("[data-content-type='checkListItem']")).toHaveCount(1);

  // Another page, moved into the first by Move to…, from its row's menu.
  const garden = page.url();
  await burger.tap();
  await page.getByRole("button", { name: "New page" }).tap();
  await expect(page).not.toHaveURL(garden);
  await title.fill("Recipes");
  await burger.tap();
  await tree.getByRole("button", { name: "Actions for Recipes" }).tap();
  await page.getByRole("menuitem", { name: "Move to…" }).tap();
  const picker = page.getByRole("dialog", { name: /^Move/ });
  await picker.getByRole("option", { name: "Garden" }).tap();
  await expect(picker).toBeHidden();
  await expect(tree.locator("[data-depth='1']")).toHaveText("Recipes");

  // A database, its rows as cards.
  const recipes = page.url();
  await page.getByRole("button", { name: "New database" }).tap();
  await expect(page).not.toHaveURL(recipes);
  await title.fill("Beds");
  const beds = page.url();
  await page.getByRole("button", { name: "New", exact: true }).first().tap();
  await expect(page).not.toHaveURL(beds);
  await expect(title).toHaveValue("");
  await title.fill("Carrots");
  await page.goBack();
  await expect(page.locator("[data-cards] [data-card='Carrots']")).toBeVisible();
  await expect(page.locator("[data-database-table]")).toHaveCount(0);
});
