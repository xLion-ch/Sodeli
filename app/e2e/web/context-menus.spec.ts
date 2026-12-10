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

test("moves a page with Move to…, picking where it goes, from the tree and the favourites", async ({ page }) => {
  await setUpAdmin(page);
  const title = page.getByRole("textbox", { name: "Title" });
  for (const name of ["Garden", "Kitchen", "Recipes"]) {
    const before = page.url();
    await page.getByRole("button", { name: "New page" }).click();
    await expect(page).not.toHaveURL(before);
    await title.fill(name);
  }
  const menu = page.locator("[data-context-menu]");
  const tree = page.getByRole("tree", { name: "Personal" });
  const row = (name: string) => tree.locator("[data-page][data-depth]").filter({ hasText: name });
  const picker = page.getByRole("dialog", { name: /^Move/ });

  // Into another page, found by typing, which expands to show it.
  await row("Recipes").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Move to…" }).click();
  await expect(picker.getByRole("option", { name: "Recipes" })).toHaveCount(0);
  await picker.getByRole("textbox", { name: "Find a page" }).fill("kit");
  await expect(picker.getByRole("option")).toHaveText(["Top level", "Kitchen"]);
  await picker.getByRole("option", { name: "Kitchen" }).click();
  await expect(picker).toBeHidden();
  await expect(row("Recipes")).toHaveAttribute("data-depth", "1");

  // Not into itself or below it: Kitchen's own subpage isn't offered.
  await row("Kitchen").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Move to…" }).click();
  await expect(picker.getByRole("option")).toHaveText(["Top level", "Garden"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(row("Kitchen")).toHaveAttribute("data-depth", "1");

  // From the favourites, back to the top.
  await page.getByRole("link", { name: "Recipes" }).click();
  await page.getByRole("button", { name: "Add to favourites" }).click();
  await page.locator("[data-favorite][data-depth]").filter({ hasText: "Recipes" }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Move to…" }).click();
  await picker.getByRole("option", { name: "Top level" }).click();
  await expect(row("Recipes")).toHaveAttribute("data-depth", "0");
});
