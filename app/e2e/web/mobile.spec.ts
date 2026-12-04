import { expect, type Locator, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("on a phone, the sidebar closes once something opens from it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await setUpAdmin(page);
  const burger = page.getByRole("button", { name: "Show or hide the sidebar" });
  const sync = page.locator("[data-sync]");

  await burger.click();
  await expect(sync).toBeInViewport();
  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(sync).not.toBeInViewport();

  // The page already open, too.
  await burger.click();
  await expect(sync).toBeInViewport();
  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(sync).not.toBeInViewport();

  await burger.click();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).toHaveURL(/\/pages\//);
  await expect(sync).not.toBeInViewport();
});

/** A one-finger swipe, as a touch screen sends it. */
async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("in the installed web app, a swipe from the left edge opens the sidebar, and one to the left closes it", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true });
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }));
  const page = await context.newPage();
  await setUpAdmin(page);
  const sync = page.locator("[data-sync]");
  await expect(sync).not.toBeInViewport();

  // Not from the middle of the page.
  await swipe(page, { x: 150, y: 400 }, { x: 350, y: 410 });
  await page.waitForTimeout(300);
  await expect(sync).not.toBeInViewport();

  await swipe(page, { x: 5, y: 400 }, { x: 250, y: 410 });
  await expect(sync).toBeInViewport();
  await swipe(page, { x: 250, y: 400 }, { x: 40, y: 405 });
  await expect(sync).not.toBeInViewport();

  // A touch at the very edge is the app's, so that iOS doesn't also go back a page; one further in isn't.
  const prevented = (x: number) =>
    page.evaluate(`(() => {
      const touch = new Touch({ identifier: 1, target: document.body, clientX: ${x}, clientY: 400 });
      const event = new TouchEvent("touchstart", { touches: [touch], changedTouches: [touch], cancelable: true, bubbles: true });
      document.body.dispatchEvent(event);
      document.body.dispatchEvent(new TouchEvent("touchend", { changedTouches: [touch], bubbles: true }));
      return event.defaultPrevented;
    })()`);
  expect(await prevented(5)).toBe(true);
  expect(await prevented(100)).toBe(false);
  expect(await prevented(385)).toBe(true);

  // A tap there still clicks what's under it: the burger, which opens the sidebar.
  const burger = page.getByRole("button", { name: "Show or hide the sidebar" });
  const box = (await burger.boundingBox())!;
  expect(box.x).toBeLessThan(20);
  await page.touchscreen.tap(Math.max(box.x + 2, 1), box.y + box.height / 2);
  await expect(sync).toBeInViewport();
  await context.close();
});

test("in the installed web app, a swipe from the left edge goes back from a subpage, and one from the right edge opens the outline", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true });
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }));
  const page = await context.newPage();
  await setUpAdmin(page);
  const sync = page.locator("[data-sync]");
  const title = page.getByRole("textbox", { name: "Title" });

  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).toHaveURL(/\/pages\//);
  await title.fill("Garden");
  const garden = page.url();

  // On a first-level page, the sidebar, from which a subpage.
  await swipe(page, { x: 5, y: 400 }, { x: 250, y: 410 });
  await expect(sync).toBeInViewport();
  await page.getByRole("tree", { name: "Pages" }).getByRole("button", { name: "Actions for Garden" }).click();
  await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  await expect(page).not.toHaveURL(garden);
  await expect(sync).not.toBeInViewport();
  await title.fill("Plums");

  // On the subpage, the outline from the right edge, closed by a swipe to the right.
  const outline = page.locator("[data-outline-drawer] [role='dialog']");
  await swipe(page, { x: 385, y: 400 }, { x: 150, y: 410 });
  await expect(outline).toBeVisible();
  await swipe(page, { x: 150, y: 400 }, { x: 370, y: 405 });
  await expect(outline).toBeHidden();

  // From the left edge, back to the page before rather than the sidebar.
  await swipe(page, { x: 5, y: 400 }, { x: 250, y: 410 });
  await expect(page).toHaveURL(garden);
  await page.waitForTimeout(300);
  await expect(sync).not.toBeInViewport();
  await context.close();
});

test("on a touch screen, a tap in the sidebar isn't taken for a hover, which iOS would want a second tap after", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true });
  const page = await context.newPage();
  await setUpAdmin(page);
  const burger = page.getByRole("button", { name: "Show or hide the sidebar" });
  const tree = page.getByRole("tree", { name: "Pages" });
  const title = page.getByRole("textbox", { name: "Title" });
  // A tap at the middle of what's in the sidebar, once it has slid in.
  const tap = async (target: Locator) => {
    await expect(page.locator("[data-sync]")).toBeInViewport({ ratio: 1 });
    let box = await target.boundingBox();
    await expect
      .poll(async () => {
        const before = box;
        box = await target.boundingBox();
        return box !== null && before !== null && box.x === before.x && box.y === before.y;
      })
      .toBe(true);
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  };

  await burger.click();
  await page.getByRole("button", { name: "New page" }).click();
  await title.fill("Garden");
  const garden = page.url();
  await burger.click();
  await tree.getByRole("button", { name: "Actions for Garden" }).click();
  await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  await expect(page).not.toHaveURL(garden);
  await title.fill("Plums");

  // A tap that opens nothing: the row's dots stay hidden, as a mouse's hover would show them.
  await burger.click();
  await tap(tree.getByRole("button", { name: "Hide subpages" }));
  await expect(tree.getByRole("link", { name: "Plums" })).toHaveCount(0);
  await expect(tree.getByRole("button", { name: "Actions for Garden" })).toHaveCSS("opacity", "0");

  // A page opens at the first tap.
  await tap(tree.getByRole("link", { name: "Garden" }));
  await expect(page).toHaveURL(garden);
  await context.close();
});

test("on a phone, nothing is wider than the screen: the page doesn't scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await setUpAdmin(page);
  const burger = page.getByRole("button", { name: "Show or hide the sidebar" });
  const wide = () =>
    page.evaluate<{ scroll: number; width: number }>(
      "({ scroll: document.documentElement.scrollWidth, width: window.innerWidth })",
    );

  await burger.click();
  await page.getByRole("button", { name: "New page" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("A page with a rather long title that goes on and on");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Some text, and a long word: Donaudampfschifffahrtsgesellschaftskapitänsmütze");
  await expect.poll(async () => (await wide()).scroll).toBeLessThanOrEqual((await wide()).width);

  await burger.click();
  await page.getByRole("button", { name: "New database" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Books");
  await expect.poll(async () => (await wide()).scroll).toBeLessThanOrEqual((await wide()).width);
});
