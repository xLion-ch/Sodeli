import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, PORT, SERVER_DIR, writeServerConfig } from "./e2e/support/env";

/**
 * End-to-end tests (npm run e2e): the web app in Chromium, the desktop app in Electron, and the web app on a phone and
 * an iPad (e2e/mobile): an iPhone on WebKit and a Pixel on Chromium go through a few flows, an iPad on WebKit sees the
 * desktop's layout. All against a PHP server of their own on the test database. One test at a time, since they share
 * the database, which each test empties.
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
    { name: "mobile-iphone", testDir: "e2e/mobile", testMatch: "phone.spec.ts", use: devices["iPhone 15"] },
    { name: "mobile-pixel", testDir: "e2e/mobile", testMatch: "phone.spec.ts", use: devices["Pixel 7"] },
    // The profile has no screen, which tells a phone from an iPad (installed.ts): an iPad mini's.
    {
      name: "mobile-ipad",
      testDir: "e2e/mobile",
      testMatch: "ipad.spec.ts",
      use: { ...devices["iPad Mini"], screen: { width: 768, height: 1024 } },
    },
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
