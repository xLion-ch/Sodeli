import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

/**
 * An iPad on WebKit (playwright.config.ts), upright and in a window as narrow as Split View's: it behaves as the
 * desktop does, with none of what's for phones.
 */

test.beforeEach(() => resetDatabase());

for (const [name, viewport] of [
  ["upright", { width: 768, height: 1024 }],
  ["in Split View", { width: 375, height: 1024 }],
] as const) {
  test(`sees the desktop's layout, ${name}`, async ({ browser, contextOptions }) => {
    const context = await browser.newContext({ ...contextOptions, viewport });
    const page = await context.newPage();
    await setUpAdmin(page);
    await expect(page.locator("html")).not.toHaveClass(/sodeli-phone/);
    const title = page.getByRole("textbox", { name: "Title" });

    // Upright, the sidebar is open beside the page; narrower, behind the burger.
    const burger = page.getByRole("button", { name: "Show or hide the sidebar" });
    const narrow = await burger.isVisible();
    const sidebar = async () => {
      if (narrow) await burger.tap();
    };
    // Narrower, the sidebar covers the page, and slides away once a page opens from it: until then, a tap meets it.
    const sidebarGone = async () => {
      if (narrow) await expect(page.getByRole("navigation")).not.toBeInViewport();
    };
    await sidebar();
    await page.getByRole("button", { name: "New page" }).tap();
    await sidebarGone();
    await title.fill("Garden");
    await page.locator(".bn-editor").tap();
    await page.keyboard.type("Plums");
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toHaveCount(0);

    // A database's table, not cards; its filters in a popover, not a drawer.
    await sidebar();
    await page.getByRole("button", { name: "New database" }).tap();
    await expect(page.locator("[data-database-table]")).toBeVisible();
    await expect(page.locator("[data-cards]")).toHaveCount(0);
    await sidebarGone();
    await page.getByRole("button", { name: "Filter" }).tap();
    await expect(page.locator("[data-filters]")).toBeVisible();
    await expect(page.locator("[data-sheet]")).toHaveCount(0);

    // A dialog of the desktop's size, and the settings on one page.
    await page.goto("/settings?tab=security");
    await expect(page.getByRole("heading", { name: "Password", exact: true })).toBeVisible();
    await expect(page.locator("[data-settings-section]")).toHaveCount(0);
    await context.close();
  });
}

test("leaves room for the window's controls left of the tabs, as an app on the Home Screen", async ({
  browser,
  contextOptions,
}) => {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  await setUpAdmin(page);
  const tabs = page.getByRole("tablist");
  expect((await tabs.boundingBox())!.x).toBeLessThan(72);

  // As iOS tells the Home Screen's web app.
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }));
  await page.reload();
  await expect(page.locator("[data-header]")).toHaveCSS("padding-left", "72px");
  expect((await tabs.boundingBox())!.x).toBeGreaterThanOrEqual(72);
  await context.close();
});
