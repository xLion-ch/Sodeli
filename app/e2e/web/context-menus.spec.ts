import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("opens the same actions as the dots by a right-click: pages, tabs and database rows", async ({ page }) => {
  await setUpAdmin(page);
  const title = page.getByRole("textbox", { name: "Title" });
  await page.getByRole("button", { name: "New page" }).click();
  await title.fill("Garden");
  const menu = page.locator("[data-context-menu]");

  // A page in the sidebar: renamed from its menu.
  await page.locator("[data-page][data-depth]").filter({ hasText: "Garden" }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Rename" }).click();
  await page.locator("[data-page][data-depth]").getByRole("textbox", { name: "Title" }).fill("Allotment");
  await page.keyboard.press("Enter");
  await expect(title).toHaveValue("Allotment");

  // Opened in a tab of its own, and the other tab closed from the tab's menu.
  await page.locator("[data-page][data-depth]").filter({ hasText: "Allotment" }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Open in a new tab" }).click();
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await tabs.last().click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Close other tabs" }).click();
  await expect(tabs).toHaveCount(1);

  // A database's row, in its table: right-clicking a cell's text keeps the browser's menu, elsewhere the row's.
  await page.getByRole("button", { name: "New database" }).click();
  await title.fill("Beds");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.locator("[data-database-table] tbody tr").last().getByRole("textbox", { name: "Name" }).fill("Carrots");
  await page.keyboard.press("Enter");
  await page.locator('[data-database-table] tr[data-row="Carrots"] td').first().click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Open as a page" }).click();
  await expect(title).toHaveValue("Carrots");
});
