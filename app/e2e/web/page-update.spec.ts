import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { SERVER_DIR } from "../support/env";
import { ADMIN, resetDatabase, setUpAdmin } from "../support/helpers";

const PAGE = path.join(SERVER_DIR, "ui", "index.html");

test.beforeEach(() => resetDatabase());

test("opens from the service worker, then offers a newer build", async ({ page }) => {
  const build = fs.readFileSync(PAGE, "utf8");
  try {
    await setUpAdmin(page);
    await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
    await page.reload();
    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
    await expect(page.locator("[data-page-update]")).toHaveCount(0);

    // A new build on the server: the page opens from the service worker's copy, which learns of it meanwhile.
    fs.writeFileSync(PAGE, build.replace(/(<meta name="sodeli-build" content=")[^"]+/, "$1a-newer-build"));
    await page.reload();
    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
    const notice = page.locator("[data-page-update]");
    await expect(notice).toBeVisible();

    await notice.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
    await expect(page.locator('meta[name="sodeli-build"]')).toHaveAttribute("content", "a-newer-build");
    await expect(page.locator("[data-page-update]")).toHaveCount(0);
  } finally {
    fs.writeFileSync(PAGE, build);
  }
});
