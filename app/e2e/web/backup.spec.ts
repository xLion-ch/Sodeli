import { expect, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BACKUP_DAV, BASE_URL, SERVER_DIR } from "../support/env";
import { ADMIN, enterInstallCode, logIn, makeNightlyBackup, resetDatabase, setUpAdmin } from "../support/helpers";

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

  await page.goto("/settings?tab=data");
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
  await page.goto("/settings?tab=data");
  await page
    .locator("[data-restore-input]")
    .setInputFiles({ name: "notes.zip", mimeType: "application/zip", buffer: Buffer.from("no zip") });
  await expect(page.locator("[data-backup-message]")).toHaveText("This file isn't a Sodeli backup of this kind.");
});

test("the admin backs up the server, which restores onto an empty one", async ({ page, browser }, info) => {
  await setUpAdmin(page);
  await newPage(page, "Trip");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await page.goto("/settings?tab=data");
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

/** A 1 × 1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Copies the nightly backup's WebDAV into a folder, as a sync tool does: every folder by PROPFIND, every file by GET.
 * Answers the paths it copied.
 */
async function syncByWebDav(folder: string): Promise<string[]> {
  const authorization = `Basic ${Buffer.from(`${BACKUP_DAV.username}:${BACKUP_DAV.password}`).toString("base64")}`;
  const copied: string[] = [];
  const visit = async (href: string): Promise<void> => {
    const listing = await fetch(`${BASE_URL}${href}`, { method: "PROPFIND", headers: { authorization, depth: "1" } });
    expect(listing.status).toBe(207);
    const responses = (await listing.text()).split("<d:response>").slice(1);
    for (const response of responses) {
      const child = decodeURIComponent(/<d:href>([^<]*)<\/d:href>/.exec(response)![1]!);
      if (child === href) continue;
      if (response.includes("<d:collection/>")) {
        await visit(child);
        continue;
      }
      const file = await fetch(`${BASE_URL}${child}`, { headers: { authorization } });
      expect(file.status).toBe(200);
      const target = path.join(folder, child.slice("/backup/".length));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(await file.arrayBuffer()));
      copied.push(child.slice("/backup/".length));
    }
  };
  await visit("/backup/");
  return copied;
}

test("the nightly backup, synced by WebDAV and zipped as a folder, restores onto an empty server", async ({
  page,
  browser,
}, info) => {
  // server/var/backup/ is development's server's too: it starts and ends empty.
  const nightly = path.join(SERVER_DIR, "var/backup");
  fs.rmSync(nightly, { recursive: true, force: true });
  try {
    await setUpAdmin(page);
    await newPage(page, "Trip");
    await page.locator(".bn-editor").click();
    await page.keyboard.type("/image");
    await page
      .getByRole("option", { name: /^Image/ })
      .first()
      .click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByText("Upload image").click();
    await (await chooser).setFiles({ name: "beach.png", mimeType: "image/png", buffer: PNG });
    await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

    makeNightlyBackup();
    const folder = path.join(info.outputDir, "Sodeli backup");
    // The manifest, every table, and the image, among the files of development's server, which shares var/files/.
    const copied = await syncByWebDav(folder);
    expect(copied).toContain("sodeli-backup.json");
    expect(copied.filter((file) => file.startsWith("tables/"))).toHaveLength(13);
    expect(copied.filter((file) => file.startsWith("files/")).length).toBeGreaterThan(0);
    // Read-only.
    const put = await fetch(`${BASE_URL}/backup/sodeli-backup.json`, {
      method: "PUT",
      headers: {
        authorization: `Basic ${Buffer.from(`${BACKUP_DAV.username}:${BACKUP_DAV.password}`).toString("base64")}`,
      },
      body: "{}",
    });
    expect(put.status).toBe(405);
    // Zipped as a folder, as a NAS or a computer zips one.
    const backup = path.join(info.outputDir, "Sodeli backup.zip");
    execFileSync("zip", ["-q", "-r", "-X", backup, "Sodeli backup"], { cwd: info.outputDir });

    // A new server: empty, its files gone too, with the same install code.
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
    await other.getByRole("navigation").getByRole("link", { name: "Trip" }).click();
    await expect
      .poll(() =>
        other
          .locator(".bn-editor img.bn-visual-media")
          .evaluate((img: { complete: boolean; naturalWidth: number }) => img.complete && img.naturalWidth === 1)
          .catch(() => false),
      )
      .toBe(true);
  } finally {
    fs.rmSync(nightly, { recursive: true, force: true });
  }
});
