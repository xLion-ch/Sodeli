import { chromium, expect, type Page, test } from "@playwright/test";
import path from "node:path";
import { TMP_DIR } from "../support/env";
import { ADMIN, logIn, qrVideo, resetDatabase, serverText, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const urlBefore = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(urlBefore);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

function sidebarPage(page: Page, title: string) {
  return page.locator("[data-page]").getByRole("link", { name: title, exact: true });
}

async function synced(page: Page): Promise<void> {
  await expect(page.locator("[data-sync]")).toHaveAttribute("data-sync", "synced", { timeout: 15_000 });
}

/** Turns encryption on in the settings, and answers the key, as shown. */
async function turnOn(page: Page): Promise<string> {
  await page.goto("/settings?tab=security");
  await page.getByRole("button", { name: "Turn on encryption" }).click();
  const key = (await page.locator("[data-key-text]").textContent())!;
  await page.locator("[data-key-saved]").click();
  await page.locator("[data-key-confirm]").fill(key.toLowerCase());
  await page.locator("[data-encrypt]").click();
  await expect(page.locator("[data-encryption-state]")).toHaveAttribute("data-encryption-state", "on", {
    timeout: 30_000,
  });
  await expect(page.locator("[data-rewrite]")).toHaveCount(0);
  return key;
}

test("encrypts the account's pages, which another device opens with the key, and decrypts them again", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  await newPage(page, "Secret plans");
  await synced(page);
  expect(serverText()).toContain("Secret plans");

  const key = await turnOn(page);
  expect(key).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  expect(serverText()).not.toContain("Secret plans");

  await sidebarPage(page, "Secret plans").click();
  await expect(page.locator("[data-lock]")).toHaveAttribute("data-lock", "encrypted");

  // Another device: its pages wait for the key, which it's asked for after logging in.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await expect(other.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
  await expect(other.getByRole("dialog", { name: "Your encryption key" })).toBeVisible();
  await other.locator("[data-key-input]").fill("0000-0000-0000-0000-0000-0000-0000-0000");
  await other.locator("[data-key-submit]").click();
  await expect(other.locator("[data-key-error]")).toBeVisible();
  await other.locator("[data-key-input]").fill(key);
  await other.locator("[data-key-submit]").click();
  await expect(sidebarPage(other, "Secret plans")).toBeVisible({ timeout: 15_000 });

  // A page written there arrives sealed, and opens here.
  await newPage(other, "From the other device");
  await synced(other);
  expect(serverText()).not.toContain("From the other device");
  await page.locator("[data-sync]").click();
  await expect(sidebarPage(page, "From the other device")).toBeVisible({ timeout: 15_000 });

  // Shared by link, after asking, it's stored in plaintext.
  await sidebarPage(page, "Secret plans").click();
  await page.getByRole("button", { name: "Links" }).click();
  await page.getByRole("button", { name: "Create link" }).click();
  await page.locator("[data-plain-continue]").click();
  await expect(page.getByText("Link created")).toBeVisible({ timeout: 30_000 });
  expect(serverText()).toContain("Secret plans");
  expect(serverText()).not.toContain("From the other device");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-lock]")).toHaveAttribute("data-lock", "link");

  // Off: everything in plaintext again.
  await page.goto("/settings?tab=security");
  await page.getByRole("button", { name: "Turn off encryption" }).click();
  await page.locator("[data-encryption-off]").click();
  await expect(page.locator("[data-encryption-state]")).toHaveAttribute("data-encryption-state", "off", {
    timeout: 30_000,
  });
  expect(serverText()).toContain("From the other device");
});

test("passes the key by QR code to a device with a camera", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Holiday photos");
  await synced(page);
  await turnOn(page);

  // Shown again after the password.
  await page.getByRole("button", { name: "Show key" }).click();
  await page.getByRole("textbox", { name: "Password" }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Show", exact: true }).click();
  const key = (await page.locator("[data-key-text]").textContent())!.replace(/-/g, "");
  await expect(page.getByRole("img", { name: "QR code of your encryption key" })).toBeVisible();

  // Another device, whose camera films that QR code.
  const video = path.join(TMP_DIR, "key.y4m");
  qrVideo(`sodeli-key:1:${key}`, video);
  const camera = await chromium.launch({
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-video-capture=${video}`,
    ],
  });
  try {
    const context = await camera.newContext({
      baseURL: page.url().replace(/\/settings.*$/, ""),
      permissions: ["camera"],
    });
    const other = await context.newPage();
    await logIn(other);
    await expect(other.getByRole("dialog", { name: "Your encryption key" })).toBeVisible();
    await other.getByRole("button", { name: "Scan a QR code" }).click();
    await expect(sidebarPage(other, "Holiday photos")).toBeVisible({ timeout: 20_000 });
  } finally {
    await camera.close();
  }
});
