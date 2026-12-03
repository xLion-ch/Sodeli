import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string, text: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.locator(".bn-editor").click();
  await page.keyboard.type(text);
}

test("searches titles and text on the device, offline too", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes", "Leek soup with crème fraîche");
  await newPage(page, "Travel", "Rome in spring");
  await page.waitForTimeout(500);

  // Without the server: the search reads the local store.
  await page.route("**/api/**", (route) => route.abort());

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Search" }).click();
  const input = page.getByRole("textbox", { name: "Search" });
  const results = page.getByRole("listbox", { name: "Results" });

  await input.fill("creme soup");
  await expect(results.getByRole("option")).toHaveCount(1);
  await expect(results.getByRole("option")).toContainText("Recipes");
  await expect(results.getByRole("option")).toContainText("Leek soup with crème fraîche");

  await input.fill("travel");
  await expect(results.getByRole("option")).toHaveText(["Travel"]);
  await input.fill("nothing like this");
  await expect(results).toContainText("No pages found.");

  // The field's x empties it, and leaves the focus in it.
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await expect(results).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear", exact: true })).toHaveCount(0);

  // Enter right after typing opens the first result.
  await input.fill("leek");
  await input.press("Enter");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Recipes");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The keyboard shortcut opens it too.
  await page.getByRole("textbox", { name: "Title" }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("textbox", { name: "Search" })).toBeFocused();
});

test("on Home, the keyboard shortcut goes to Home's own search, not to the dialog", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes", "Leek soup");
  await page.waitForTimeout(500);
  await page.goto("/");
  await expect(page.getByText("Welcome, Ada")).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("main").getByRole("textbox", { name: "Search" })).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.type("leek");
  await expect(page.getByRole("listbox", { name: "Results" }).getByRole("option")).toContainText("Recipes");
});
