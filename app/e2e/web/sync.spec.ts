import { expect, test } from "@playwright/test";
import { ADMIN, logOut, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("shows where the sync stands, and syncs on a click", async ({ page }) => {
  await setUpAdmin(page);
  const status = page.locator("[data-sync]");
  await expect(status).toHaveAccessibleName("Synced");

  await page.route("**/api/**", (route) => route.abort());
  await status.click();
  await expect(status).toHaveAccessibleName("Offline");

  await page.unroute("**/api/**");
  await status.click();
  await expect(status).toHaveAccessibleName("Synced");
});

test("logging out deletes the account's data from the browser", async ({ page }) => {
  await setUpAdmin(page);
  // As strings: the end-to-end tests are typed without the DOM.
  const databases = () => page.evaluate("indexedDB.databases().then((dbs) => dbs.map((db) => db.name))");
  await expect.poll(databases).toEqual(["sodeli-1"]);

  await logOut(page);

  await expect.poll(databases).toEqual([]);
});

test("opens without the server, from the service worker", async ({ page, context }) => {
  await setUpAdmin(page);
  await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
  await page.reload();
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();

  await context.setOffline(true);
  await page.goto("/settings");

  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Offline");
  await context.setOffline(false);
});
