import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

test("links pages with @, opens them, and shows the pages that link here", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes");
  const recipes = page.url();
  await newPage(page, "Shopping");

  await page.locator(".bn-editor").click();
  await page.keyboard.type("Ingredients for @Rec");
  await page.getByRole("option", { name: "Recipes" }).click();
  await page.keyboard.type("today");
  const link = page.locator(".bn-editor [data-page-link]");
  await expect(link).toHaveText("Recipes");

  await link.click();
  await expect(page).toHaveURL(recipes);
  const linkedFrom = page.locator("[data-linked-from]");
  await expect(linkedFrom.getByRole("link", { name: "Shopping" })).toBeVisible();

  // The link shows the page's title as it is now.
  await page.getByRole("textbox", { name: "Title" }).fill("Cookbook");
  await linkedFrom.getByRole("link", { name: "Shopping" }).click();
  await expect(page.locator(".bn-editor [data-page-link]")).toHaveText("Cookbook");
  await expect(page.locator(".bn-editor")).toContainText("Ingredients for Cookbook today");
});

test("shows a page's subpages under it, and opens them", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Trips");
  const trips = page.url();
  await expect(page.locator("[data-subpages]")).toHaveCount(0);

  await page.getByRole("treeitem", { name: "Trips" }).hover();
  await page.getByRole("button", { name: "Actions for Trips" }).click();
  await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  await expect(page).not.toHaveURL(trips);
  await page.getByRole("textbox", { name: "Title" }).fill("Lisbon");
  const lisbon = page.url();

  await page.getByRole("treeitem", { name: "Trips" }).getByText("Trips").click();
  await expect(page).toHaveURL(trips);
  await page.locator("[data-subpages]").getByRole("link", { name: "Lisbon" }).click();
  await expect(page).toHaveURL(lisbon);
});
