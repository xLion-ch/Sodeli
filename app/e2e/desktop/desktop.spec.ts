import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { BASE_URL, SERVER_DIR } from "../support/env";
import {
  addPasskey,
  addVirtualAuthenticator,
  ADMIN,
  enterInstallCode,
  launchDesktop,
  logOut,
  resetDatabase,
} from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("asks for the server, checks it and keeps it", async () => {
  const { app, page, userData } = await launchDesktop();
  try {
    await expect(page).toHaveURL(/\/server$/);
    await page.getByLabel("Server address").fill("http://localhost:9");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("No server answers at this address.")).toBeVisible();

    await page.getByLabel("Server address").fill(BASE_URL);
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page).toHaveURL(/\/setup$/);
    const settings = JSON.parse(fs.readFileSync(path.join(userData, "settings.json"), "utf8"));
    expect(settings.serverUrl).toBe(BASE_URL);

    // Setup and login through protocol.ts's forwarding, with the device's bearer token.
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
    await logOut(page);
    await expect(page.getByText(`Server: localhost:8181`)).toBeVisible();
  } finally {
    await app.close();
  }
});

test("another server deletes what the device keeps of the one before, after asking", async () => {
  const { app, page } = await launchDesktop({ serverUrl: BASE_URL });
  // As strings: the end-to-end tests are typed without the DOM.
  const databases = () => page.evaluate("indexedDB.databases().then((dbs) => dbs.map((db) => db.name))");
  try {
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
    await expect.poll(databases).toEqual(["sodeli-1"]);
    // Logged out by the server, as a revoked or expired device is: the store stays.
    await page.evaluate("localStorage.removeItem('sodeli.session')");
    await page.reload();
    await expect(page).toHaveURL(/\/login$/);

    await page.getByRole("link", { name: "Change" }).click();
    // The same server under another name, which is another server to the app: localhost's address that it
    // listens on, which php -S picks.
    const other = await firstAnswering(["127.0.0.1", "[::1]"].map((host) => BASE_URL.replace("localhost", host)));
    await page.getByLabel("Server address").fill(other);
    await page.getByRole("button", { name: "Connect" }).click();
    const dialog = page.getByRole("dialog", { name: "Connect to another server?" });
    await expect(dialog.getByText("This device still keeps pages from localhost:")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(await databases()).toEqual(["sodeli-1"]);

    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await dialog.getByRole("button", { name: "Delete and connect" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(`Server: ${new URL(other).host}`)).toBeVisible();
    await expect.poll(databases).toEqual([]);
  } finally {
    await app.close();
  }
});

/** The first of the addresses at which the test server answers. */
async function firstAnswering(urls: string[]): Promise<string> {
  for (const url of urls) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) return url;
    } catch {
      // Not listening there.
    }
  }
  throw new Error("The test server answers at none of its addresses");
}

test("the menu's Settings… opens the settings", async () => {
  const { app, page } = await launchDesktop({ serverUrl: BASE_URL });
  try {
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();

    await app.evaluate(({ BrowserWindow, Menu }) => {
      const items = Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu?.items ?? []);
      items.find((item) => item.label === "&Settings…")!.click(undefined, BrowserWindow.getAllWindows()[0]);
    });

    await expect(page).toHaveURL(/\/settings$/);
  } finally {
    await app.close();
  }
});

test("the menu's Export as Markdown… and Export as PDF… save the page where the save dialog says", async () => {
  const { app, page, userData } = await launchDesktop({ serverUrl: BASE_URL });
  try {
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await page.getByRole("button", { name: "New page" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Diary");
    await page.waitForTimeout(300);

    // The save dialog, answered as if the user picked a place.
    const target = path.join(userData, "Diary.md");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, target);
    await app.evaluate(({ BrowserWindow, Menu }) => {
      const items = Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu?.items ?? []);
      items.find((item) => item.label === "&Export as Markdown…")!.click(undefined, BrowserWindow.getAllWindows()[0]);
    });

    await expect.poll(() => fs.existsSync(target) && fs.readFileSync(target, "utf8")).toBe("# Diary\n");

    // Export as PDF…: the page shown, made on the device, through the same dialog.
    const pdf = path.join(userData, "Diary.pdf");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, pdf);
    await app.evaluate(({ BrowserWindow, Menu }) => {
      const items = Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu?.items ?? []);
      items.find((item) => item.label === "Export as &PDF…")!.click(undefined, BrowserWindow.getAllWindows()[0]);
    });
    // Its dialog first, then the save dialog.
    await page.locator("[data-pdf-export-run]").click();
    await expect.poll(() => fs.existsSync(pdf) && fs.readFileSync(pdf).subarray(0, 5).toString()).toBe("%PDF-");
  } finally {
    await app.close();
  }
});

test("the menu's items with shortcuts reach the page: new pages, tabs, find, the shortcuts", async () => {
  const { app, page } = await launchDesktop({ serverUrl: BASE_URL });
  const choose = (label: string) =>
    app.evaluate(({ BrowserWindow, Menu }, label) => {
      const items = Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu?.items ?? []);
      items.find((item) => item.label === label)!.click(undefined, BrowserWindow.getAllWindows()[0]);
    }, label);
  const tabs = page.getByRole("tablist", { name: "Open pages" }).getByRole("tab");
  try {
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await expect(page.getByRole("button", { name: "New page" })).toBeVisible();

    // The menu has the keys: ⌘N on a Mac, Ctrl+N elsewhere.
    const accelerators = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!
        .items.flatMap((menu) => menu.submenu?.items ?? [])
        .filter((item) => item.accelerator)
        .map((item) => [item.label, item.accelerator]),
    );
    expect(accelerators).toContainEqual(["&New Page", "CmdOrCtrl+N"]);
    expect(accelerators).toContainEqual(["Close &Tab", "CmdOrCtrl+W"]);

    const title = page.getByRole("textbox", { name: "Title" });
    await choose("&New Page");
    await expect(title).toHaveValue("");
    await title.fill("Harvest notes");
    await choose("New Su&bpage");
    await expect(title).toHaveValue("");
    await title.fill("Apples");
    await expect(page.locator('[data-page][data-depth="1"]')).toHaveText("Apples");

    await choose("New T&ab");
    await expect(tabs).toHaveText(["Apples", "Home"]);
    await choose("Pre&vious Tab");
    await expect(title).toHaveValue("Apples");
    await choose("Close &Tab");
    await expect(tabs).toHaveText(["Home"]);
    await choose("&Reopen Closed Tab");
    await expect(tabs).toHaveText(["Apples", "Home"]);

    // Find in the page: typed a letter at a time, the focus stays in the field; the matches are highlighted and marked
    // by the scroll bar.
    await page.locator(".bn-editor").click();
    await page.keyboard.type("Red plums, green Plums");
    await choose("&Find…");
    const find = page.getByRole("textbox", { name: "Find in the page" });
    const bar = page.locator("[data-find-bar]");
    const highlights = () =>
      page.evaluate<number[]>(
        "['sodeli-find', 'sodeli-find-active'].map((name) => CSS.highlights.get(name)?.size ?? 0)",
      );
    await expect(find).toBeFocused();
    await find.pressSequentially("plums");
    await expect(find).toBeFocused();
    await expect(find).toHaveValue("plums");
    await expect(bar).toContainText("1 of 2");
    expect(await highlights()).toEqual([1, 1]);
    await expect(page.locator("[data-find-marks] > *")).toHaveCount(2);
    await find.press("Enter");
    await expect(bar).toContainText("2 of 2");
    await expect(find).toBeFocused();
    await find.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(page.locator("[data-find-marks]")).toHaveCount(0);
    expect(await highlights()).toEqual([0, 0]);

    await choose("&Keyboard Shortcuts");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(dialog.getByRole("row", { name: /^New page/ })).toContainText(
      process.platform === "darwin" ? "⌘N" : "Ctrl+N",
    );
    await expect(dialog.getByText("Find in the page")).toBeVisible();
    await page.keyboard.press("Escape");

    // The last tab closes the window: on macOS the app keeps running, elsewhere it quits with it.
    await choose("Close &Tab");
    await expect(tabs).toHaveCount(1);
    if (process.platform === "darwin") {
      await choose("Close &Tab");
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0);
    } else {
      const closed = app.waitForEvent("close");
      // The app may quit before the menu's click has answered.
      await choose("Close &Tab").catch(() => {});
      await closed;
    }
  } finally {
    await app.close();
  }
});

test("uploads a page's image through the forwarding, and saves it where the save dialog says", async () => {
  const { app, page, userData } = await launchDesktop({ serverUrl: BASE_URL });
  try {
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await page.getByRole("button", { name: "New page" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Album");
    await page.locator(".bn-editor").click();
    await page.keyboard.type("/image");
    await page
      .getByRole("option", { name: /^Image/ })
      .first()
      .click();
    const contents = Buffer.from("not really a PNG");
    const chooser = page.waitForEvent("filechooser");
    await page.getByText("Upload image").click();
    await (await chooser).setFiles({ name: "photo.png", mimeType: "image/png", buffer: contents });
    await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

    const target = path.join(userData, "photo.png");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, target);
    await page.locator(".bn-editor .bn-file-block-content-wrapper").first().click();
    await page.getByRole("button", { name: "Download image" }).click();

    await expect.poll(() => fs.existsSync(target) && fs.readFileSync(target, "utf8")).toBe(contents.toString());
    // On the server, uploaded through sodeli://app/api with its contents as they were.
    const files = path.join(SERVER_DIR, "var/files");
    const uploaded = fs
      .readdirSync(files)
      .flatMap((space) => fs.readdirSync(path.join(files, space)).map((file) => path.join(files, space, file)));
    expect(uploaded.map((file) => fs.readFileSync(file, "utf8"))).toContain(contents.toString());
  } finally {
    await app.close();
  }
});

test("logs in with a passkey through the browser", async ({ page: browser }) => {
  await addVirtualAuthenticator(browser);
  await browser.goto("/");
  await enterInstallCode(browser);
  await browser.getByLabel("Name").fill(ADMIN.name);
  await browser.getByLabel("Email address").fill(ADMIN.email);
  await browser.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await browser.getByRole("button", { name: "Create the admin account" }).click();
  await expect(browser.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
  await addPasskey(browser);
  await logOut(browser);

  const { app, page } = await launchDesktop({ serverUrl: BASE_URL });
  try {
    // The system browser is this test's browser: shell.openExternal hands it the URL.
    await app.evaluate(({ shell }) => {
      (globalThis as { opened?: string[] }).opened = [];
      shell.openExternal = async (url: string) => void (globalThis as { opened?: string[] }).opened!.push(url);
    });
    await page.getByRole("button", { name: "Log in with a passkey" }).click();
    await expect(page.getByText("Continue in your browser…")).toBeVisible();
    const [url] = await app.evaluate(() => (globalThis as { opened?: string[] }).opened!);
    expect(url).toMatch(/\/desktop-login\?state=[\w-]{43}&challenge=[\w-]{43}$/);

    await browser.goto(url!);
    // The page opens the link itself, and as a button, not a link anyone could copy: catch it on its way.
    const opened = browser.waitForEvent("request", (request) => request.url().startsWith("sodeli:"));
    await browser.getByRole("button", { name: "Log in with a passkey" }).click();
    await expect(browser.getByRole("button", { name: "Open Sodeli" })).toBeVisible();
    await expect(browser.getByRole("link", { name: "Open Sodeli" })).toHaveCount(0);
    const link = (await opened).url();
    expect(link).toMatch(/^sodeli:\/\/auth\?code=[\w-]{43}&state=[\w-]{43}$/);

    // The system hands the link to the app: on macOS as open-url.
    const openUrl = (href: string) =>
      app.evaluate(({ app }, href) => app.emit("open-url", { preventDefault() {} }, href), href);
    await openUrl(link!.replace(/state=[\w-]{43}/, `state=${"x".repeat(43)}`));
    await expect(page).toHaveURL(/\/login$/);
    await openUrl(link!);

    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
  } finally {
    await app.close();
  }
});

test("opens the window where it was left", async () => {
  const first = await launchDesktop();
  await first.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.setBounds({ x: 120, y: 90, width: 900, height: 700 }),
  );
  // The window saves its place half a second after it stops moving, and as it closes.
  await first.page.waitForTimeout(1000);
  await first.app.close();

  const again = await launchDesktop(undefined, first.userData);
  try {
    const bounds = await again.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds());
    expect(bounds).toEqual({ x: 120, y: 90, width: 900, height: 700 });
  } finally {
    await again.app.close();
  }
});

test("reminds of a task that fell due with a notification, which opens its page", async () => {
  test.setTimeout(90_000);
  const { app, page } = await launchDesktop({ serverUrl: BASE_URL });
  try {
    // Notifications, recorded rather than shown.
    await app.evaluate(({ Notification }) => {
      const shown: Electron.Notification[] = [];
      (globalThis as { shown?: Electron.Notification[] }).shown = shown;
      Notification.isSupported = () => true;
      Notification.prototype.show = function (this: Electron.Notification) {
        shown.push(this);
      };
    });
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await page.getByRole("button", { name: "New page" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("Chores");
    await page.keyboard.press("Enter");
    await page.keyboard.type("[] Take out the bins !");
    await page.getByRole("option", { name: "Today" }).click();
    await page.locator(".bn-editor [data-due]").click();
    await page.getByRole("switch", { name: "Include time" }).check();
    await page.getByRole("textbox", { name: "Time" }).fill("00:00");
    await page.keyboard.press("Escape");
    await expect(page.locator(".bn-editor [data-due]")).toHaveText("Today, 00:00");
    await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
    const chores = page.url();
    await page.goto(new URL("/", chores).href);

    // The app looks every half minute.
    await expect
      .poll(
        () =>
          app.evaluate(() =>
            ((globalThis as { shown?: Electron.Notification[] }).shown ?? []).map(({ title, body }) => ({
              title,
              body,
            })),
          ),
        { timeout: 40_000 },
      )
      .toEqual([{ title: "Take out the bins", body: "Chores" }]);
    await app.evaluate(() => (globalThis as { shown?: Electron.Notification[] }).shown![0]!.emit("click"));
    await expect(page).toHaveURL(chores);
  } finally {
    await app.close();
  }
});

test("on macOS, closing the window hides it, so that reminders go on, and the Dock shows it again", async () => {
  test.skip(process.platform !== "darwin", "macOS only");
  test.setTimeout(120_000);
  const { app, page } = await launchDesktop({ serverUrl: BASE_URL });
  try {
    await app.evaluate(({ Notification }) => {
      const shown: Electron.Notification[] = [];
      (globalThis as { shown?: Electron.Notification[] }).shown = shown;
      Notification.isSupported = () => true;
      Notification.prototype.show = function (this: Electron.Notification) {
        shown.push(this);
      };
    });
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();

    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();

    // A test notification, from the settings.
    await page.goto(new URL("/settings", page.url()).href);
    await page.getByRole("button", { name: "Show a test notification" }).click();
    await expect(page.locator("[data-reminder-test]")).toHaveAttribute("data-reminder-test", "shown");
    expect(
      await app.evaluate(() => (globalThis as { shown?: Electron.Notification[] }).shown!.map(({ title }) => title)),
    ).toEqual(["Sodeli"]);

    const windows = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => ({ visible: window.isVisible() })),
      );
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await expect.poll(windows).toEqual([{ visible: false }]);
    await app.evaluate(({ app }) => app.emit("activate"));
    await expect.poll(windows).toEqual([{ visible: true }]);
  } finally {
    await app.close();
  }
});

test("the menu speaks the language chosen in the settings", async () => {
  const { app, page } = await launchDesktop({ serverUrl: BASE_URL });
  const labels = () =>
    app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!
        .items.flatMap((menu) => menu.submenu?.items ?? [])
        .map((item) => item.label.replace("&", "")),
    );
  try {
    await enterInstallCode(page);
    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email address").fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByRole("button", { name: "Create the admin account" }).click();
    await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
    expect(await labels()).toContain("Settings…");

    await page.goto(new URL("/settings", page.url()).href);
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "Deutsch" }).click();
    await expect(page.getByRole("heading", { name: "Einstellungen", exact: true })).toBeVisible();
    await expect.poll(labels).toContain("Einstellungen…");
  } finally {
    await app.close();
  }
});
