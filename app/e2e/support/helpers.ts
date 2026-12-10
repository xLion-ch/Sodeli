import { _electron as electron, type Browser, expect, type ElectronApplication, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { encode as encodeQr } from "uqr";
import { APP_DIR, INSTALL_CODE, SERVER_CONFIG, TMP_DIR } from "./env";

export const ADMIN = { name: "Ada", email: "ada@example.com", password: "a long password" };

/** An empty, migrated database, and the install code: every test starts from a fresh server, without users. */
export function resetDatabase(): void {
  execFileSync("php", [path.join(APP_DIR, "e2e/support/reset-database.php")], {
    env: { ...process.env, SODELI_CONFIG: SERVER_CONFIG, SODELI_INSTALL_CODE: INSTALL_CODE },
    stdio: "inherit",
  });
}

/** Makes the test server's hourly backup at once, as the cron does each hour. */
export function makeHourlyBackup(): void {
  execFileSync("php", [path.join(APP_DIR, "e2e/support/hourly-backup.php")], {
    env: { ...process.env, SODELI_CONFIG: SERVER_CONFIG },
    stdio: "inherit",
  });
}

/** Everything the test server's database holds of pages (records, changes, versions), as one text. */
export function serverText(): string {
  return execFileSync("php", [path.join(APP_DIR, "e2e/support/server-text.php")], {
    env: { ...process.env, SODELI_CONFIG: SERVER_CONFIG },
    encoding: "utf8",
  });
}

/**
 * A video of a QR code, as Chromium's fake camera plays it (--use-file-for-fake-video-capture): frames of 4:2:0 YUV,
 * the code black on white, filling the middle of the picture.
 */
export function qrVideo(text: string, file: string): void {
  const { size, data } = encodeQr(text, { ecc: "M", border: 4 });
  const width = 640;
  const height = 480;
  const scale = Math.floor(Math.min(width, height) / size);
  const left = Math.floor((width - size * scale) / 2);
  const top = Math.floor((height - size * scale) / 2);
  const luma = Buffer.alloc(width * height, 235);
  for (let y = 0; y < size * scale; y++) {
    for (let x = 0; x < size * scale; x++) {
      if (data[Math.floor(y / scale)]![Math.floor(x / scale)]) luma[(top + y) * width + left + x] = 16;
    }
  }
  const chroma = Buffer.alloc((width / 2) * (height / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), luma, chroma]);
  const frames = Array.from({ length: 10 }, () => frame);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`), ...frames]),
  );
}

/** Types the install code on the setup screen, which comes before the admin's account. */
export async function enterInstallCode(page: Page): Promise<void> {
  await page.getByLabel("Install code").fill(INSTALL_CODE);
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Makes the admin on the setup screen, which a fresh server opens on. */
export async function setUpAdmin(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(/\/setup$/);
  await enterInstallCode(page);
  await page.getByLabel("Name").fill(ADMIN.name);
  await page.getByLabel("Email address").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Create the admin account" }).click();
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
}

export async function logIn(page: Page, email = ADMIN.email, password = ADMIN.password): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
}

export async function logOut(page: Page, name = ADMIN.name): Promise<void> {
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  // It asks first, saying what logging out deletes from the device.
  await page.getByRole("dialog", { name: "Log out?" }).getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

/**
 * Makes another account with the admin's invitation link, from the admin's page in settings, and answers its page,
 * logged in, in a browser context of its own. The invitation names the address, as one the admin emailed does
 * (the test server's emails fail: support/env.ts), so that the address needs no code to confirm it.
 */
export async function invite(admin: Page, browser: Browser, name: string, email: string): Promise<Page> {
  await admin.goto("/settings?tab=admin");
  await admin.getByLabel("Email (optional)").fill(email);
  await admin.getByRole("button", { name: "Create link" }).click();
  const link = await admin.locator("input[readonly]").inputValue();
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await guest.getByLabel("Name").fill(name);
  await expect(guest.getByLabel("Email address")).toHaveValue(email);
  await guest.getByLabel("Password", { exact: true }).fill("another long password");
  await guest.getByRole("button", { name: "Create account" }).click();
  await expect(guest.getByText(`Welcome, ${name}`)).toBeVisible();
  return guest;
}

/** The OTP an authenticator app shows for a base32 secret now, or `steps` time steps later (RFC 6238). */
export function totp(secret: string, steps = 0): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/\s/g, "")]
    .map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac[19]! & 0x0f;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** A passkey for the page, as Touch ID or Windows Hello would be: Chromium's virtual authenticator. */
export async function addVirtualAuthenticator(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/** Adds a passkey in the settings of the logged-in page. */
export async function addPasskey(page: Page): Promise<void> {
  await page.goto("/settings?tab=security");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/^Added /)).toBeVisible();
}

/**
 * Outside CI, the desktop app runs in the background (background.cjs): invisible windows that never take the focus,
 * so the tests leave the computer usable meanwhile. SODELI_E2E_FOREGROUND=1 shows them, as on CI.
 */
const BACKGROUND_ARGS =
  process.env.CI || process.env.SODELI_E2E_FOREGROUND ? [] : ["-r", path.join(APP_DIR, "e2e/support/background.cjs")];

/**
 * The desktop app, from the build (npm run build), with a userData folder of its own, and in English whatever the
 * system's language. `settings` goes into its settings.json first; `existingUserData` starts it again on an earlier
 * launch's.
 */
export async function launchDesktop(
  settings?: Record<string, unknown>,
  existingUserData?: string,
): Promise<{ app: ElectronApplication; page: Page; userData: string }> {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const userData = existingUserData ?? fs.mkdtempSync(path.join(TMP_DIR, "user-data-"));
  if (settings || !existingUserData) {
    fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify(settings ?? {}));
  }
  const app = await electron.launch({
    args: [...BACKGROUND_ARGS, APP_DIR, `--user-data-dir=${userData}`, "--lang=en-US"],
    cwd: APP_DIR,
  });
  return { app, page: await app.firstWindow(), userData };
}

/** A space's section in the sidebar, with its pages, by its name. */
export function spaceSection(page: Page, name: string) {
  return page.locator("[data-space]").filter({
    has: page.locator("[data-tree-heading]").getByText(name, { exact: true }),
  });
}

/** Picks `item` from a space's menu in the sidebar. */
export async function spaceAction(page: Page, space: string, item: string): Promise<void> {
  await page.getByRole("button", { name: `Actions for the space ${space}` }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** Makes a space from the sidebar, which shows it then. */
export async function createSpace(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "New space", exact: true }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Create space" }).click();
  await expect(spaceSection(page, name)).toBeVisible();
}
