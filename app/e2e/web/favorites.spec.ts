import { expect, type Page, test } from "@playwright/test";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const urlBefore = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(urlBefore);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

test("stars pages of any space into the account's favourites, on all its devices", async ({ page, browser }) => {
  await setUpAdmin(page);
  const favorites = page.locator("[data-favorites]");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await newPage(page, "Diary");
  await page.getByRole("button", { name: "Add to favourites" }).click();
  await expect(page.getByRole("button", { name: "Remove from favourites" })).toBeVisible();

  const switcher = page.getByRole("button", { name: "Switch space" });
  await switcher.click();
  await page.getByRole("menuitem", { name: "New space…" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Work");
  await page.getByRole("button", { name: "Create space" }).click();
  await newPage(page, "Plans");
  await page.getByRole("button", { name: "Add to favourites" }).click();
  await expect(favorites.getByRole("link")).toHaveText(["Diary", "Plans"]);

  // With its subpages, as a tree.
  const plans = page.url();
  await page.getByRole("tree", { name: "Pages" }).getByRole("button", { name: "Actions for Plans" }).click();
  await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  await expect(page).not.toHaveURL(plans);
  await page.getByRole("textbox", { name: "Title" }).fill("Q1");
  await favorites.getByRole("button", { name: "Show subpages" }).click();
  await expect(favorites.getByRole("link")).toHaveText(["Diary", "Plans", "Q1"]);
  await favorites.getByRole("link", { name: "Plans" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Plans");
  await favorites.getByRole("link", { name: "Q1" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Q1");
  await favorites.getByRole("button", { name: "Hide subpages" }).click();
  await expect(favorites.getByRole("link")).toHaveText(["Diary", "Plans"]);

  // A favourite of another space opens from the sidebar.
  await favorites.getByRole("link", { name: "Diary" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Diary");
  await expect(switcher).toHaveText("Personal");
  await expect(favorites.getByRole("link")).toHaveText(["Diary", "Plans"]);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // Another device of the account has them too.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await expect(other.locator("[data-favorites]").getByRole("link")).toHaveText(["Diary", "Plans"]);

  await page.getByRole("button", { name: "Remove from favourites" }).click();
  await expect(favorites.getByRole("link")).toHaveText(["Plans"]);
});

test("stars a page from its menu in the sidebar's tree, by its dots or a right click", async ({ page }) => {
  await setUpAdmin(page);
  const favorites = page.locator("[data-favorites]");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await newPage(page, "Ideas");

  await page.getByRole("button", { name: "Actions for Ideas" }).click();
  await page.getByRole("menuitem", { name: "Add to favourites" }).click();
  await expect(favorites.getByRole("link")).toHaveText(["Ideas"]);
  await expect(page.getByRole("button", { name: "Remove from favourites" })).toBeVisible();
  await expect(page.getByRole("menu")).toHaveCount(0);

  await page.getByRole("tree", { name: "Pages" }).getByRole("link", { name: "Ideas" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove from favourites" }).click();
  await expect(favorites.getByRole("link")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add to favourites" })).toBeVisible();
});

test("orders the favourites by dragging them, and from their menus", async ({ page }) => {
  await setUpAdmin(page);
  for (const title of ["Diary", "Plans", "Recipes"]) {
    await newPage(page, title);
    await page.getByRole("button", { name: "Add to favourites" }).click();
    await expect(page.getByRole("button", { name: "Remove from favourites" })).toBeVisible();
  }
  const favorites = page.locator("[data-favorites]");
  const rows = favorites.locator("[data-favorite]");
  await expect(favorites.getByRole("link")).toHaveText(["Diary", "Plans", "Recipes"]);

  await rows
    .filter({ hasText: "Recipes" })
    .dragTo(rows.filter({ hasText: "Diary" }), { targetPosition: { x: 40, y: 2 } });
  await expect(favorites.getByRole("link")).toHaveText(["Recipes", "Diary", "Plans"]);

  await rows.filter({ hasText: "Plans" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move up" }).click();
  await expect(favorites.getByRole("link")).toHaveText(["Recipes", "Plans", "Diary"]);
  await page.reload();
  await expect(favorites.getByRole("link")).toHaveText(["Recipes", "Plans", "Diary"]);
});

test("moves pages inside the favourites as in the page tree: into a page, and beside a subpage", async ({ page }) => {
  await setUpAdmin(page);
  const favorites = page.locator("[data-favorites]");
  const rows = favorites.locator("[data-favorite]");
  for (const title of ["Trips", "Rome", "Paris"]) await newPage(page, title);
  await page.getByRole("tree", { name: "Pages" }).getByRole("link", { name: "Trips" }).click();
  await page.getByRole("button", { name: "Add to favourites" }).click();
  await expect(favorites.getByRole("link")).toHaveText(["Trips"]);

  // A page of the tree dropped onto a favourite's middle goes inside it.
  await page
    .locator("[data-page]")
    .filter({ hasText: "Rome" })
    .dragTo(rows.filter({ hasText: "Trips" }), { targetPosition: { x: 60, y: 14 } });
  await expect(favorites.getByRole("link")).toHaveText(["Trips", "Rome"]);
  await page
    .locator("[data-page]")
    .filter({ hasText: "Paris" })
    .dragTo(rows.filter({ hasText: "Trips" }), { targetPosition: { x: 60, y: 14 } });
  await expect(favorites.getByRole("link")).toHaveText(["Trips", "Rome", "Paris"]);

  // A subpage dragged within the favourites moves as in the tree, there too.
  await rows.filter({ hasText: "Paris" }).dragTo(rows.filter({ hasText: "Rome" }), { targetPosition: { x: 60, y: 2 } });
  await expect(favorites.getByRole("link")).toHaveText(["Trips", "Paris", "Rome"]);
});

test("folds the favourites and the pages away by their headings, until shown again", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Ideas");
  await page.getByRole("button", { name: "Add to favourites" }).click();
  const favorites = page.getByRole("tree", { name: "Favourites" });
  const pages = page.getByRole("tree", { name: "Pages" });
  await expect(favorites.getByRole("link", { name: "Ideas" })).toBeVisible();

  await page.getByRole("button", { name: "Favourites", exact: true }).click();
  await expect(favorites).toHaveCount(0);
  await expect(pages.getByRole("link", { name: "Ideas" })).toBeVisible();
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await expect(pages).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pages", exact: true })).toHaveAttribute("aria-expanded", "false");

  await page.reload();
  await expect(page.getByRole("button", { name: "Pages", exact: true })).toBeVisible();
  await expect(favorites).toHaveCount(0);
  await expect(pages).toHaveCount(0);
  await page.getByRole("button", { name: "Favourites", exact: true }).click();
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await expect(favorites.getByRole("link", { name: "Ideas" })).toBeVisible();
  await expect(pages.getByRole("link", { name: "Ideas" })).toBeVisible();
});
