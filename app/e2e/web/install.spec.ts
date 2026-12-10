import { expect, test } from "@playwright/test";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { SERVER_DIR, testDatabase, TMP_DIR } from "../support/env";
import { ADMIN, enterInstallCode, resetDatabase } from "../support/helpers";

/**
 * The installer, on a server of its own without config.php: its SODELI_CONFIG names a file that isn't there yet, and
 * that the installer writes. GitHub's feed is a folder that isn't there either, so nothing goes out.
 */
const PORT = 8182;
const URL = `http://localhost:${PORT}`;
const CONFIG = path.join(TMP_DIR, "install", "config.php");

let server: ChildProcess;

test.beforeEach(async () => {
  resetDatabase();
  fs.rmSync(path.dirname(CONFIG), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  server = spawn("php", ["-S", `localhost:${PORT}`, "-t", "public", "public/index.php"], {
    cwd: SERVER_DIR,
    env: { ...process.env, SODELI_CONFIG: CONFIG, SODELI_UPDATE_FEED: `file://${path.join(TMP_DIR, "no-feed")}` },
    stdio: "ignore",
  });
  await expect(async () => expect((await fetch(`${URL}/api/health`)).ok).toBe(true)).toPass();
});

test.afterEach(() => {
  server.kill();
  fs.rmSync(path.dirname(CONFIG), { recursive: true, force: true });
  // What the installer leaves in var/, which development's server shares: the update setting and the probe.
  fs.rmSync(path.join(SERVER_DIR, "var", "update"), { recursive: true, force: true });
  for (const name of fs.readdirSync(path.join(SERVER_DIR, "var"))) {
    if (name.startsWith("probe-")) fs.rmSync(path.join(SERVER_DIR, "var", name));
  }
});

test("installs a server step by step, then makes its admin", async ({ page }) => {
  const database = testDatabase();
  await page.goto(`${URL}/`);
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.locator("[data-install-step]")).toHaveText("1 / 7 · Welcome");
  await page.getByRole("button", { name: "Begin" }).click();

  await enterInstallCode(page);

  await expect(page.locator('[data-requirement="var-served"]')).toHaveAttribute("data-level", "ok");
  await expect(page.locator('[data-requirement="php"]')).toHaveAttribute("data-level", "ok");
  await expect(page.locator('[data-requirement="github"]')).toHaveAttribute("data-level", "warning");
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel("Host").fill(database.host);
  await page.getByLabel("Port").fill(String(database.port));
  await page.getByLabel("Database").fill(database.name);
  await page.getByLabel("User").fill(database.user);
  await page.getByLabel("Password", { exact: true }).fill("wrong");
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await page.getByRole("button", { name: "Check the connection" }).click();
  await expect(page.locator("[data-database-result]")).toContainText("Can't connect");
  await page.getByLabel("Password", { exact: true }).fill(database.password);
  await page.getByRole("button", { name: "Check the connection" }).click();
  // reset-database.php migrated it: Sodeli's tables, which the installation keeps.
  await expect(page.locator("[data-database-result]")).toContainText("holds Sodeli already");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByLabel("Send emails")).not.toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.locator("[data-cron-url]")).toHaveValue(`${URL}/api/cron`);
  await expect(page.locator("[data-cron-header]")).toHaveValue(/^Authorization: Bearer [A-Za-z0-9_-]{43}$/);
  await page.getByLabel("Tell me").check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  await page.getByLabel("Name").fill(ADMIN.name);
  await page.getByLabel("Email address").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Create the admin account" }).click();
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();

  const config = fs.readFileSync(CONFIG, "utf8");
  expect(config).toContain(`'name' => '${database.name}'`);
  expect(config).toMatch(/'cron_token' => '[A-Za-z0-9_-]{43}'/);

  // In a repository's server/, the settings say it doesn't update itself.
  await page.goto(`${URL}/settings?tab=admin`);
  await expect(page.getByText("This server runs from a repository: it doesn't update itself.")).toBeVisible();
});
