import { expect, type Page, test } from "@playwright/test";
import { ADMIN, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string, text: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
}

test("welcomes, searches every space, and lists the pages last edited, as many as set", async ({ page }) => {
  await setUpAdmin(page);
  await expect(page.getByRole("heading", { name: `Welcome, ${ADMIN.name}` })).toBeVisible();
  for (const [title, text] of [
    ["Alpha", "apples"],
    ["Beta", "bananas"],
    ["Gamma", "grapes"],
  ]) {
    await newPage(page, title!, text!);
  }
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await page.goto("/");

  const recent = page.locator("[data-recent]").getByRole("link");
  await expect(recent).toHaveText([/^Gamma/, /^Beta/, /^Alpha/]);

  // The search on the page, without the dialog.
  const main = page.getByRole("main");
  await main.getByRole("textbox", { name: "Search" }).fill("bananas");
  await expect(main.getByRole("option")).toHaveText([/Beta/]);
  await main.getByRole("option").click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Beta");

  // How many, in the settings.
  await page.goto("/settings");
  await page.getByText("2", { exact: true }).click();
  // Checked once the store has the change: the page opens again at once, from the service worker.
  await expect(page.getByRole("radio", { name: "2", exact: true })).toBeChecked();
  await page.goto("/");
  await expect(recent).toHaveText([/^Gamma/, /^Beta/]);
  await page.goto("/settings");
  await page.getByText("0", { exact: true }).click();
  // Checked once the store has the change: the page opens again at once, from the service worker.
  await expect(page.getByRole("radio", { name: "0", exact: true })).toBeChecked();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: `Welcome, ${ADMIN.name}` })).toBeVisible();
  await expect(page.locator("[data-recent]")).toHaveCount(0);
});
