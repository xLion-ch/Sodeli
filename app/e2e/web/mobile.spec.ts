import { expect, type Locator, type Page, test } from "@playwright/test";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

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

  // A touch near the edge is the app's, as it starts and as it moves, so that iOS doesn't also go back a page: as far
  // in as the app's own swipe starts. One further in isn't.
  const prevented = (x: number) =>
    page.evaluate(`(() => {
      const touch = new Touch({ identifier: 1, target: document.body, clientX: ${x}, clientY: 400 });
      const moved = new Touch({ identifier: 1, target: document.body, clientX: ${x} + 5, clientY: 400 });
      const start = new TouchEvent("touchstart", { touches: [touch], changedTouches: [touch], cancelable: true, bubbles: true });
      const move = new TouchEvent("touchmove", { touches: [moved], changedTouches: [moved], cancelable: true, bubbles: true });
      document.body.dispatchEvent(start);
      document.body.dispatchEvent(move);
      document.body.dispatchEvent(new TouchEvent("touchend", { changedTouches: [moved], bubbles: true }));
      return [start.defaultPrevented, move.defaultPrevented];
    })()`);
  expect(await prevented(5)).toEqual([true, true]);
  expect(await prevented(25)).toEqual([true, true]);
  expect(await prevented(100)).toEqual([false, false]);
  expect(await prevented(365)).toEqual([true, true]);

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
  await page.getByRole("tree", { name: "Personal" }).getByRole("button", { name: "Actions for Garden" }).click();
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
  const tree = page.getByRole("tree", { name: "Personal" });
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

test("on a phone, a toolbar formats the text while it has the focus; not on an iPad", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 760 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await setUpAdmin(page);
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(toolbar).toBeHidden();

  const editor = page.locator(".bn-editor");
  await editor.click();
  await expect(toolbar).toBeVisible();
  await expect(toolbar).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("Plums");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  await toolbar.getByRole("button", { name: "Bold" }).tap();
  await expect(editor.locator("strong")).toHaveText("Plums");
  await expect(toolbar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");

  // A task, then another below it, indented under it and out again.
  await page.keyboard.press("ArrowRight");
  await toolbar.getByRole("button", { name: "Checkbox" }).tap();
  await expect(editor.locator("[data-content-type='checkListItem']")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Pears");
  await toolbar.getByRole("button", { name: "Indent" }).tap();
  await expect(editor.locator(".bn-block-group .bn-block-group [data-content-type='checkListItem']")).toHaveText(
    "Pears",
  );
  await toolbar.getByRole("button", { name: "Outdent" }).tap();
  await expect(editor.locator(".bn-block-group .bn-block-group")).toHaveCount(0);

  // A link, typed into the toolbar, on the selected word.
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  await toolbar.getByRole("button", { name: "Link" }).tap();
  await toolbar.getByRole("textbox", { name: "Address" }).fill("https://example.com/pears");
  await toolbar.getByRole("button", { name: "Set link" }).tap();
  await expect(editor.locator("a[href='https://example.com/pears']")).toHaveText("Pears");

  // The slash menu, and undo.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await toolbar.getByRole("button", { name: "Insert a block" }).tap();
  await expect(page.locator(".bn-suggestion-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.type("Apples");
  await toolbar.getByRole("button", { name: "Undo" }).tap();
  await expect(editor).not.toContainText("Apples");

  // Gone once the text loses the focus.
  await page.getByRole("textbox", { name: "Title" }).click();
  await expect(toolbar).toBeHidden();
  await context.close();

  // An iPad, even as narrow as a phone in Split View, has none.
  const ipad = await browser.newContext({
    viewport: { width: 375, height: 1000 },
    screen: { width: 820, height: 1180 },
    hasTouch: true,
  });
  const tablet = await ipad.newPage();
  await logIn(tablet);
  await tablet.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await tablet.getByRole("button", { name: "New page" }).click();
  await tablet.locator(".bn-editor").click();
  await tablet.keyboard.type("Quinces");
  await expect(tablet.getByRole("toolbar", { name: "Formatting" })).toHaveCount(0);
  await ipad.close();
});

test("on a phone, a tap in a block shows its handle, whose menu moves it up and down", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 760 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await setUpAdmin(page);
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await page.getByRole("button", { name: "New page" }).click();
  const editor = page.locator(".bn-editor");
  await editor.click();
  await page.keyboard.type("Apples");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Pears");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Plums");
  const paragraphs = editor.locator("[data-content-type='paragraph']");
  const handle = page.locator(".bn-side-menu [draggable]");

  // Typing hides the handle; a tap in a block shows it beside that block.
  await expect(handle).toBeHidden();
  await paragraphs.filter({ hasText: "Pears" }).tap();
  await expect(handle).toBeVisible();
  const pears = (await paragraphs.filter({ hasText: "Pears" }).boundingBox())!;
  await expect
    .poll(async () => {
      const box = (await handle.boundingBox())!;
      return Math.round(box.y + box.height / 2 - (pears.y + pears.height / 2));
    })
    .toBe(0);

  await handle.tap();
  await page.getByRole("menuitem", { name: "Move up" }).tap();
  await expect(paragraphs).toHaveText(["Pears", "Apples", "Plums"]);

  await paragraphs.filter({ hasText: "Apples" }).tap();
  await handle.tap();
  await page.getByRole("menuitem", { name: "Move down" }).tap();
  await expect(paragraphs).toHaveText(["Pears", "Plums", "Apples"]);
  await context.close();
});

test("on a phone, dialogs fill the screen and close by an arrow at the left; settings are a list of screens", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 760 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await setUpAdmin(page);

  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await page.getByRole("button", { name: "Search" }).click();
  const search = page.getByRole("dialog", { name: "Search" });
  await expect(search).toBeVisible();
  await expect.poll(async () => (await search.boundingBox())?.width).toBe(390);
  await expect.poll(async () => (await search.boundingBox())?.height).toBe(760);
  const close = search.locator(".mantine-Modal-close");
  expect((await close.boundingBox())!.x).toBeLessThan(50);
  await close.click();
  await expect(search).toBeHidden();

  // Settings: a list under the tabs' names, each section a screen of its own, which back leaves.
  await page.goto("/settings");
  await expect(page.getByRole("tab", { name: "Security" })).toHaveCount(0);
  const security = page.locator("[data-settings-group='security']");
  await expect(security.getByText("Security", { exact: true })).toBeVisible();
  const password = security.locator("[data-settings-section='password']");
  await expect(password).toBeVisible();
  await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);
  await password.click();
  await expect(page).toHaveURL(/\/settings\?section=password$/);
  await expect(page.getByRole("heading", { name: "Password", exact: true })).toBeVisible();
  await expect(page.locator("[data-settings-section]")).toHaveCount(0);
  await page.goBack();
  await expect(password).toBeVisible();
  await password.click();
  await page.getByRole("button", { name: "Back to the settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await context.close();

  // An iPad: the desktop's dialogs and settings.
  const ipad = await browser.newContext({
    viewport: { width: 744, height: 1000 },
    screen: { width: 744, height: 1133 },
    hasTouch: true,
  });
  const tablet = await ipad.newPage();
  await logIn(tablet);
  await expect(tablet.locator("[data-sync]")).toBeAttached();
  await tablet.goto("/settings?tab=security");
  await expect(tablet.getByRole("heading", { name: "Password", exact: true })).toBeVisible();
  await expect(tablet.locator("[data-settings-section]")).toHaveCount(0);
  // In tabs, each kept in the address; a section's address opens its tab.
  await tablet.getByRole("tab", { name: "Data" }).click();
  await expect(tablet).toHaveURL(/\/settings\?tab=data$/);
  await expect(tablet.getByRole("heading", { name: "Backup", exact: true })).toBeVisible();
  await expect(tablet.getByRole("heading", { name: "Password", exact: true })).toHaveCount(0);
  await tablet.goto("/settings?section=users");
  await expect(tablet.getByRole("tab", { name: "Administration" })).toHaveAttribute("aria-selected", "true");
  await ipad.close();
});

test("on a phone, tree rows, menu items and icon buttons are about 44 px, as touch screens want; not on an iPad", async ({
  browser,
}) => {
  const sizes = async (
    screen: { width: number; height: number },
    viewport: { width: number; height: number },
    first: boolean,
  ) => {
    const context = await browser.newContext({ viewport, screen, hasTouch: true });
    const page = await context.newPage();
    if (first) await setUpAdmin(page);
    else await logIn(page);
    const tree = page.getByRole("tree", { name: "Personal" });
    await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
    if (first) {
      await page.getByRole("button", { name: "New page" }).click();
      await page.getByRole("textbox", { name: "Title" }).fill("Garden");
      await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
      await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
    }
    const row = tree.locator("[data-depth]").first();
    await expect(row).toBeVisible();
    const dots = tree.getByRole("button", { name: "Actions for Garden" });
    await dots.click();
    const item = page.getByRole("menuitem", { name: "Rename" });
    await expect(item).toBeVisible();
    const result = {
      row: (await row.boundingBox())!.height,
      dots: (await dots.boundingBox())!.height,
      item: (await item.boundingBox())!.height,
    };
    await context.close();
    return result;
  };

  const phone = await sizes({ width: 390, height: 844 }, { width: 390, height: 760 }, true);
  expect(phone.row).toBeGreaterThanOrEqual(44);
  expect(phone.item).toBeGreaterThanOrEqual(44);
  expect(phone.dots).toBeGreaterThanOrEqual(40);

  const ipad = await sizes({ width: 744, height: 1133 }, { width: 744, height: 1000 }, false);
  expect(ipad.row).toBeLessThan(40);
  expect(ipad.item).toBeLessThan(40);
  expect(ipad.dots).toBeLessThan(30);
});

test("the installed web app on a phone has a bar at the foot and the page's back, title and menu in its header", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 760 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
  });
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }));
  const page = await context.newPage();
  await setUpAdmin(page);
  const bar = page.getByRole("navigation", { name: "Navigation" });
  const header = page.locator("[data-header-slot]");
  const title = page.getByRole("textbox", { name: "Title" });
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(bar).toBeInViewport({ ratio: 1 });
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(52);
  // At the screen's foot from the start.
  const footer = (await page.locator(".mantine-AppShell-footer").boundingBox())!;
  expect(footer.y + footer.height).toBe(760);

  // The sidebar has neither Search nor Tasks, which the bar has, and covers the bar while it's open.
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  const navbar = page.locator(".mantine-AppShell-navbar");
  await expect(navbar.locator("[data-sync]")).toBeInViewport();
  await expect(navbar.getByRole("button", { name: "Search" })).toHaveCount(0);
  await expect(navbar.getByRole("link", { name: "Tasks" })).toHaveCount(0);
  await expect(bar).not.toBeInViewport();
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await expect(bar).toBeInViewport({ ratio: 1 });

  // A new page, whose title the header shows.
  await bar.getByRole("link", { name: "New page" }).click();
  await expect(page).toHaveURL(/\/pages\//);
  await title.fill("Garden");
  await expect(header.locator("[data-header-title]")).toHaveText("Garden");
  const garden = page.url();

  // Its menu: the star, among the page's buttons, which the page itself no longer shows.
  await expect(page.locator("[data-page-path]")).toBeHidden();
  await header.getByRole("button", { name: "Actions for Garden" }).click();
  await page.getByRole("menuitem", { name: "Add to favourites" }).click();
  await expect(page.locator("[data-favorite][data-depth]")).toHaveCount(1);

  // Tasks and Home, and back.
  await bar.getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(bar.getByRole("link", { name: "Tasks" })).toHaveAttribute("aria-current", "page");
  await bar.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/$/);
  await bar.getByRole("link", { name: "Tasks" }).click();
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await page.locator("[data-favorite][data-depth]").getByRole("link", { name: "Garden" }).click();
  await expect(page).toHaveURL(garden);
  await header.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/tasks$/);

  // Search offers the pages last opened before anything's typed.
  await bar.getByRole("button", { name: "Search" }).click();
  const search = page.getByRole("dialog", { name: "Search" });
  await expect(search.getByRole("listbox", { name: "Opened recently" }).getByRole("option")).toHaveText(["Garden"]);
  await search.getByRole("option", { name: "Garden" }).click();
  await expect(search).toBeHidden();
  await expect(page).toHaveURL(garden);

  // No tabs to open a page in.
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await page.locator("[data-page][data-depth]").filter({ hasText: "Garden" }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Open in a new tab" })).toHaveCount(0);
  await context.close();
});
