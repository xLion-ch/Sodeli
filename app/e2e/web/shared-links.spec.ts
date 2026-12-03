import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** A 1 × 1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function newPage(page: Page, title: string, parent?: string): Promise<void> {
  const before = page.url();
  if (parent) {
    const row = page.locator("[data-page]").filter({ has: page.getByRole("link", { name: parent, exact: true }) });
    await row.hover();
    await page.getByRole("button", { name: `Actions for ${parent}` }).click();
    await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  } else {
    await page.getByRole("button", { name: "New page" }).click();
  }
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

/** Whether the page's image has loaded, from a blob: URL. */
function imageLoaded(page: Page): Promise<boolean> {
  return page
    .locator(".bn-editor img.bn-visual-media")
    .evaluate(
      (img: { src: string; complete: boolean; naturalWidth: number }) =>
        img.src.startsWith("blob:") && img.complete && img.naturalWidth === 1,
      undefined,
      { timeout: 1_000 },
    )
    .catch(() => false);
}

test("a read-only link shows a page and its subpages, with their images, to anyone who has it", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  await newPage(page, "Diary");
  await newPage(page, "Trip");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Pack the tent");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/image");
  await page
    .getByRole("option", { name: /^Image/ })
    .first()
    .click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload image").click();
  await (await chooser).setFiles({ name: "tent.png", mimeType: "image/png", buffer: PNG });
  await expect.poll(() => imageLoaded(page)).toBe(true);
  await newPage(page, "Route", "Trip");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.getByRole("navigation").getByRole("link", { name: "Trip", exact: true }).click();
  await page.getByRole("button", { name: "Links", exact: true }).click();
  await expect(page.getByText("No links lead to this page.")).toBeVisible();
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByRole("textbox", { name: "Link created" }).inputValue();
  expect(link).toMatch(/\/shared\/[\w-]{43}$/);
  // Its Copy button puts it on the clipboard.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy" }).click();
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe(link);
  await expect(page.getByText(/^Made .* by Ada$/)).toBeVisible();

  // Someone without an account sees Trip and Route, read-only, with the image, and not Diary.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "Trip", level: 1 })).toBeVisible();
  await expect(visitor.locator(".bn-editor")).toContainText("Pack the tent");
  await expect(visitor.locator(".bn-editor")).toHaveAttribute("contenteditable", "false");
  await expect(visitor.getByRole("tablist")).toHaveCount(0);
  await expect.poll(() => imageLoaded(visitor)).toBe(true);
  await expect(visitor.getByRole("link", { name: "Diary" })).toHaveCount(0);
  await visitor.getByRole("link", { name: "Route" }).click();
  await expect(visitor.getByRole("heading", { name: "Route", level: 1 })).toBeVisible();
  await expect(visitor).toHaveURL(/\/shared\/[\w-]{43}\/[\w-]+$/);

  // Revoked, it leads nowhere.
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("No links lead to this page.")).toBeVisible();
  await visitor.goto(link);
  await expect(visitor.getByText("This link leads nowhere")).toBeVisible();
});

test("an editable link lets anyone who has it edit the page and its subpages", async ({ page, browser }) => {
  await setUpAdmin(page);
  await newPage(page, "Trip");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Pack the tent");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.getByRole("button", { name: "Links", exact: true }).click();
  await page.getByRole("switch", { name: "Editable" }).click();
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByRole("textbox", { name: "Link created" }).inputValue();
  await expect(page.locator("[data-link]").getByText("Can edit")).toBeVisible();
  await page.keyboard.press("Escape");

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.locator("[data-link-mode]")).toHaveText("Can edit");
  const editor = visitor.locator(".bn-editor");
  await expect(editor).toContainText("Pack the tent");
  await expect(editor).toHaveAttribute("contenteditable", "true");
  await editor.getByText("Pack the tent").click();
  await visitor.keyboard.press("End");
  await visitor.keyboard.type(" and the stove");
  await visitor.getByRole("textbox", { name: "Title" }).fill("Our trip");

  // The account's own devices get the edits as the sync pulls them: on opening, here.
  await expect(visitor.locator("[data-link-mode]")).toHaveText("Can edit");
  await expect
    .poll(async () => {
      await page.reload();
      return page.getByRole("textbox", { name: "Title" }).inputValue();
    })
    .toBe("Our trip");
  await expect(page.locator(".bn-editor")).toContainText("Pack the tent and the stove");

  // A read-only link of the same page still only shows it.
  await page.getByRole("button", { name: "Links", exact: true }).click();
  await page.getByRole("button", { name: "Create link" }).click();
  const readOnly = await page.getByRole("textbox", { name: "Link created" }).inputValue();
  const reader = await (await browser.newContext()).newPage();
  await reader.goto(readOnly);
  await expect(reader.locator("[data-link-mode]")).toHaveText("Read only");
  await expect(reader.locator(".bn-editor")).toHaveAttribute("contenteditable", "false");
  await expect(reader.getByRole("heading", { name: "Our trip", level: 1 })).toBeVisible();
});

test("a link with a password asks for it first, until its maker changes or removes it", async ({ page, browser }) => {
  await setUpAdmin(page);
  await newPage(page, "Trip");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Pack the tent");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.getByRole("button", { name: "Links", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByText("The password needs at least 8 characters.")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill("a shared secret");
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByRole("textbox", { name: "Link created" }).inputValue();
  await expect(page.locator("[data-link]").getByText("Password")).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByText("This link asks for a password")).toBeVisible();
  await visitor.getByLabel("Password", { exact: true }).fill("a guess");
  await visitor.getByRole("button", { name: "Open" }).click();
  await expect(visitor.getByText("This isn't the password.")).toBeVisible();
  await visitor.getByLabel("Password", { exact: true }).fill("a shared secret");
  await visitor.getByRole("button", { name: "Open" }).click();
  await expect(visitor.getByRole("heading", { name: "Trip", level: 1 })).toBeVisible();
  await expect(visitor.locator(".bn-editor")).toContainText("Pack the tent");
  // Once is enough, in this browser.
  await visitor.reload();
  await expect(visitor.getByRole("heading", { name: "Trip", level: 1 })).toBeVisible();

  // A new password asks again.
  await page.locator("[data-link]").getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("New password").fill("another secret");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("[data-link-editor]")).toHaveCount(0);
  await visitor.reload();
  await expect(visitor.getByText("This link asks for a password")).toBeVisible();
  await visitor.getByLabel("Password", { exact: true }).fill("another secret");
  await visitor.getByRole("button", { name: "Open" }).click();
  await expect(visitor.getByRole("heading", { name: "Trip", level: 1 })).toBeVisible();

  // Without one, anyone who has the link sees the page.
  await page.locator("[data-link]").getByRole("button", { name: "Edit" }).click();
  await page.getByRole("checkbox", { name: "Ask for a password" }).uncheck();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("[data-link]").getByText("Password")).toHaveCount(0);
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(link);
  await expect(stranger.getByRole("heading", { name: "Trip", level: 1 })).toBeVisible();
});
