import { defineConfig } from "@playwright/test";
import { BASE_URL, PORT, SERVER_DIR, writeServerConfig } from "./e2e/support/env";

/**
 * End-to-end tests (npm run e2e): the web app in Chromium, and the desktop app in Electron, both against a PHP server
 * of their own on the test database. One test at a time, since they share the database, which each test empties.
 */
const config = writeServerConfig();

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/support/global-setup.ts",
  use: {
    baseURL: BASE_URL,
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "web", testDir: "e2e/web", use: { browserName: "chromium" } },
    { name: "desktop", testDir: "e2e/desktop" },
  ],
  webServer: {
    command: `php -S localhost:${PORT} -t public public/index.php`,
    cwd: SERVER_DIR,
    url: `${BASE_URL}/api/health`,
    env: { SODELI_CONFIG: config },
    reuseExistingServer: false,
    stdout: "ignore",
    stderr: "pipe",
  },
});
