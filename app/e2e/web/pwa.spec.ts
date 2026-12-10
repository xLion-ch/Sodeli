import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("links a manifest whose icons the server serves, so the web app can be installed", async ({ page, request }) => {
  await page.goto("/spaces/some/pages/where");
  // From the root, wherever the page is (the single-file build makes other URLs relative).
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/app-icons/apple-touch-icon.png");
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);

  const response = await request.get("/manifest.webmanifest");
  expect(response.headers()["content-type"]).toBe("application/manifest+json");
  const manifest = (await response.json()) as {
    name: string;
    display: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifest).toMatchObject({ name: "Sodeli", display: "standalone", start_url: "/" });
  for (const src of [...manifest.icons.map((icon) => icon.src), "/app-icons/apple-touch-icon.png"]) {
    const icon = await request.get(src);
    expect(icon.status(), src).toBe(200);
    expect(icon.headers()["content-type"], src).toBe("image/png");
  }
});

/** An iPhone's safe area, in the web app on its Home Screen: under the status bar, above the Home indicator. */
const INSETS = { top: 59, bottom: 34 };

async function asOnAnIphone(page: Page): Promise<void> {
  await page.setViewportSize({ width: 393, height: 852 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: INSETS });
}

test("keeps out of an iPhone's status bar and Home indicator, with the app's colour behind the status bar", async ({
  page,
}) => {
  await asOnAnIphone(page);
  await page.goto("/");
  const card = page.getByRole("heading", { name: "Sodeli", level: 2 });
  await expect(card).toBeVisible();
  expect((await card.boundingBox())!.y).toBeGreaterThanOrEqual(INSETS.top);

  await setUpAdmin(page);
  const burger = page.getByRole("button", { name: "Show or hide the sidebar" });
  expect((await burger.boundingBox())!.y).toBeGreaterThanOrEqual(INSETS.top);
  const backdrop = page.locator("[data-status-bar]");
  await expect(backdrop).toHaveCSS("height", `${INSETS.top}px`);
  await expect(backdrop).toHaveCSS("background-color", "rgb(12, 166, 120)");

  // The sidebar's foot, the sync status, above the Home indicator.
  await burger.click();
  const sync = page.locator("[data-sync]");
  await expect(sync).toBeVisible();
  const box = (await sync.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(852 - INSETS.bottom);
});

test("doesn't zoom as the installed web app, but does in a browser's tab", async ({ page }) => {
  await page.goto("/");
  const viewport = page.locator('meta[name="viewport"]');
  await expect(page.getByRole("heading", { name: "Sodeli", level: 2 })).toBeVisible();
  await expect(viewport).not.toHaveAttribute("content", /user-scalable=no/);

  // As iOS tells the Home Screen's web app.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }));
  await page.reload();
  await expect(viewport).toHaveAttribute("content", /maximum-scale=1\.0, user-scalable=no, viewport-fit=cover/);
  await expect(page.locator("html")).toHaveCSS("touch-action", "pan-x pan-y");
});

test("leaves the page as it was where there's no safe area", async ({ page }) => {
  await setUpAdmin(page);
  const header = page.locator(".mantine-AppShell-header");
  await expect(header).toHaveCSS("height", "52px");
  await expect(header).toHaveCSS("padding-top", "0px");
  await expect(page.locator("[data-status-bar]")).toHaveCSS("height", "0px");
});

test("offers New page and Tasks as shortcuts, and makes a page of what's shared, where the picker says", async ({
  page,
  request,
}) => {
  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as {
    shortcuts: { name: string; url: string }[];
    share_target: { action: string; method: string };
  };
  expect(manifest.shortcuts.map(({ name, url }) => [name, url])).toEqual([
    ["New page", "/new"],
    ["Tasks", "/tasks"],
  ]);
  expect(manifest.share_target).toMatchObject({ action: "/share", method: "POST" });

  await setUpAdmin(page);
  const title = page.getByRole("textbox", { name: "Title" });

  // The shortcut New page: a page, open in its place.
  await page.goto("/new");
  await expect(page).toHaveURL(/\/spaces\/[^/]+\/pages\/[^/]+$/);
  await title.fill("Garden");

  // A share, posted as Android's Chrome posts it, which the service worker passes on.
  await page.evaluate("navigator.serviceWorker.ready.then(() => true)");
  await page.reload();
  await page.evaluate(`(() => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/share";
    for (const [name, value] of [["title", "Plums"], ["text", "Ripe in August"], ["url", "https://example.com/plums"]]) {
      const input = document.createElement("input");
      input.name = name;
      input.value = value;
      form.append(input);
    }
    document.body.append(form);
    form.submit();
  })()`);
  const picker = page.getByRole("dialog", { name: "Where does it go?" });
  await expect(picker).toBeVisible();
  await picker.getByRole("option", { name: "Garden" }).click();
  await expect(title).toHaveValue("Plums");
  await expect(page.locator(".bn-editor")).toContainText("Ripe in August");
  await expect(page.locator(".bn-editor a[href='https://example.com/plums']")).toBeVisible();
  const tree = page.getByRole("tree", { name: "Personal" });
  await tree.getByRole("button", { name: "Show subpages" }).click();
  await expect(tree.locator("[data-depth='1']")).toHaveText("Plums");
});
