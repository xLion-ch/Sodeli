import { expect, type Page, test } from "@playwright/test";
import { ADMIN, enterInstallCode, logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

/** Clicks `button` in the settings, and answers where the backup it downloads was saved. */
async function download(page: Page, button: string, folder: string): Promise<string> {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: button }).click();
  const file = await downloading;
  const path = `${folder}/${file.suggestedFilename()}`;
  await file.saveAs(path);
  return path;
}

test("backs up the account's spaces, and restores them as new ones", async ({ page }, info) => {
  await setUpAdmin(page);
  await newPage(page, "Trip");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.goto("/settings");
  const backup = await download(page, "Back up my spaces", info.outputDir);
  expect(backup).toMatch(/Sodeli backup \d{4}-\d{2}-\d{2}\.zip$/);
  await page.locator("[data-restore-input]").setInputFiles(backup);
  await expect(page.locator("[data-backup-message]")).toHaveText("Restored 1 space.");

  await page.goto("/");
  await page.getByRole("button", { name: "Switch space" }).click();
  await expect(page.getByRole("menuitem", { name: "Personal" })).toHaveCount(2);
  await page.getByRole("menuitem", { name: "Personal" }).last().click();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Trip" })).toBeVisible();

  // Something else is no backup.
  await page.goto("/settings");
  await page
    .locator("[data-restore-input]")
    .setInputFiles({ name: "notes.zip", mimeType: "application/zip", buffer: Buffer.from("no zip") });
  await expect(page.locator("[data-backup-message]")).toHaveText("This file isn't a Sodeli backup of this kind.");
});

test("the admin backs up the server, which restores onto an empty one", async ({ page, browser }, info) => {
  await setUpAdmin(page);
  await newPage(page, "Trip");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await page.goto("/settings");
  // The server asks for the password first, then lets the backup through.
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Back up the server" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
  await dialog.getByLabel("Password", { exact: true }).fill("a wrong password");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByText("This password isn't right.")).toBeVisible();
  await dialog.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  const file = await downloading;
  const backup = `${info.outputDir}/${file.suggestedFilename()}`;
  await file.saveAs(backup);
  expect(backup).toMatch(/Sodeli server backup \d{4}-\d{2}-\d{2}\.zip$/);

  // A new server: empty, with the same install code.
  resetDatabase();
  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await expect(other).toHaveURL(/\/setup$/);
  await enterInstallCode(other);
  await other.getByRole("button", { name: "Moving a server? Restore its backup instead." }).click();
  await other.locator("input[type=file]").setInputFiles(backup);
  await other.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(other.getByText("The server is restored.")).toBeVisible();

  await logIn(other, ADMIN.email, ADMIN.password);
  await expect(other.getByRole("navigation").getByRole("link", { name: "Trip" })).toBeVisible();
});
