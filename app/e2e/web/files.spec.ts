import { expect, type Page, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** A 1 × 1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function newPage(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

/** Whether the page's image has loaded, from a blob: URL. */
function imageLoaded(page: Page): Promise<boolean> {
  return page
    .locator(".bn-editor img.bn-visual-media")
    .evaluate(
      // Typed by hand: the end-to-end tests are typed without the DOM.
      (img: { src: string; complete: boolean; naturalWidth: number }) =>
        img.src.startsWith("blob:") && img.complete && img.naturalWidth === 1,
      undefined,
      { timeout: 1_000 },
    )
    .catch(() => false);
}

test("adds an image to a page, keeps it on the device, uploads it, and another device keeps it too", async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await setUpAdmin(page);
  await newPage(page, "Holidays");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/image");
  await page
    .getByRole("option", { name: /^Image/ })
    .first()
    .click();

  // Only from this device: no Embed tab, whose outside URLs the CSP wouldn't show.
  await expect(page.getByRole("tab", { name: "Upload" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Embed" })).toHaveCount(0);
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload image").click();
  await (await chooser).setFiles({ name: "beach.png", mimeType: "image/png", buffer: PNG });

  await expect.poll(() => imageLoaded(page)).toBe(true);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // Saved, never opened in a tab.
  await page.locator(".bn-editor img.bn-visual-media").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download image" }).click();
  expect((await download).suggestedFilename()).toBe("beach.png");

  // On the server only for its space's members, and never as a page of the server's own.
  const response = await page.request.get("/api/spaces/x/files/y");
  expect(response.status()).toBe(401);

  // Another device fetches the page's images as it syncs, before the page is ever opened there: offline, it shows.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await expect(other.getByRole("navigation").getByRole("link", { name: "Holidays" })).toBeVisible();
  await expect(other.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await other.context().setOffline(true);
  await other.getByRole("navigation").getByRole("link", { name: "Holidays" }).click();
  await expect.poll(() => imageLoaded(other)).toBe(true);
  await other.context().setOffline(false);

  expect(errors).toEqual([]);
});

test("adds a video, which the page loads from a blob: URL that the CSP allows", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await setUpAdmin(page);
  await newPage(page, "Clips");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/video");
  await page
    .getByRole("option", { name: /^Video/ })
    .first()
    .click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload video").click();
  await (await chooser).setFiles({ name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video") });

  await expect(page.locator(".bn-editor video")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  expect(errors.filter((error) => /Content Security Policy/i.test(error))).toEqual([]);
});

test("says when a file is too large, or there's no room left for it, and keeps neither", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Big files");
  // The server's limits come with the sync (e2e/support/env.ts: 1 MB per file and per account).
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  const choose = async (name: string, bytes: number) => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByText("Upload file").click();
    await (await chooser).setFiles({ name, mimeType: "application/pdf", buffer: Buffer.alloc(bytes, 1) });
  };
  const fileBlock = async () => {
    await page.locator('.bn-editor [data-content-type="paragraph"]').last().click();
    await page.keyboard.type("/file");
    await page.getByRole("option", { name: /^File/ }).first().click();
  };
  const alert = page.locator("[data-file-problem]");

  await fileBlock();
  await choose("huge.pdf", 1.5 * 1024 * 1024);
  await expect(alert).toHaveAttribute("data-file-problem", "too-large");
  await expect(alert).toContainText("“huge.pdf” is too large: the server takes files of up to 1 MB.");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(alert).toHaveCount(0);

  // The block stays, for another file.
  await page.keyboard.press("Escape");
  await page.getByText("Add file").click();
  await choose("first.pdf", 600 * 1024);
  await expect(page.locator(".bn-file-name-with-icon", { hasText: "first.pdf" })).toBeVisible();

  await page.keyboard.press("Escape");
  await fileBlock();
  await choose("second.pdf", 600 * 1024);
  await expect(alert).toHaveAttribute("data-file-problem", "no-room");
  await expect(alert).toContainText("There's no room on the server for “second.pdf”: 424 kB are left.");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
});

test("lists a file no page uses any more in the trash, restores it into its page, and deletes it now", async ({
  page,
}) => {
  await setUpAdmin(page);
  await newPage(page, "Trip");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/image");
  await page
    .getByRole("option", { name: /^Image/ })
    .first()
    .click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload image").click();
  await (await chooser).setFiles({ name: "beach.png", mimeType: "image/png", buffer: PNG });
  await expect.poll(() => imageLoaded(page)).toBe(true);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  const removeImage = async () => {
    await page.locator(".bn-editor img.bn-visual-media").click();
    await page.getByRole("button", { name: "Delete image" }).click();
    await expect(page.locator(".bn-editor img.bn-visual-media")).toHaveCount(0);
    // Saved once the editor's pause is over, as editor.spec.ts waits.
    await page.waitForTimeout(500);
    await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  };
  await removeImage();

  const trashed = page.locator("[data-trashed-file]");
  // Once the editor saved the edit and the sync pushed it. And once the settings' first pull is in: one taken in after
  // the restore below makes a version of the page with the image (versioner.ts), which keeps the file out of the trash.
  // The sync shows Synced before it starts, so that alone doesn't say the pull is done.
  const openTrash = () =>
    expect(async () => {
      const pulled = page.waitForResponse(
        (response) => response.request().method() === "GET" && /\/api\/spaces\/[^/]+\/changes\?/.test(response.url()),
        { timeout: 10_000 },
      );
      pulled.catch(() => {}); // a try that failed before waiting for it
      await page.goto("/settings?tab=data");
      await expect(trashed).toHaveAttribute("data-trashed-file", "beach.png", { timeout: 1_000 });
      await pulled;
      await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
    }).toPass();
  await openTrash();
  await expect(trashed).toContainText("deleted in 4 weeks");
  await expect(page.locator("[data-file-trash]")).toContainText("1 file, 70 bytes");

  // Back where it was: its page opens with it.
  await trashed.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Trip");
  await expect.poll(() => imageLoaded(page)).toBe(true);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await page.goto("/settings?tab=data");
  await expect(page.getByText("There are no files in the trash.")).toBeVisible();

  await page.goBack();
  await removeImage();
  await openTrash();
  await trashed.getByRole("button", { name: "Delete now" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete now" }).click();
  await expect(page.getByText("There are no files in the trash.")).toBeVisible();
});

test("exports a page with its image as a ZIP, the image beside the Markdown", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Album");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/image");
  await page
    .getByRole("option", { name: /^Image/ })
    .first()
    .click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload image").click();
  await (await chooser).setFiles({ name: "beach.png", mimeType: "image/png", buffer: PNG });
  await expect.poll(() => imageLoaded(page)).toBe(true);
  await page.waitForTimeout(500);

  // From the device: offline too.
  await page.route("**/api/**", (route) => route.abort());
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "This page", exact: true }).first().click(),
  ]);

  expect(download.suggestedFilename()).toBe("Album.zip");
  // Stored, not compressed: the Markdown and the image are in it as they are.
  const zip = readFileSync((await download.path())!);
  expect(zip.toString("utf8")).toContain("# Album\n\n![beach.png](beach.png)\n");
  expect(zip.includes(PNG)).toBe(true);
});

test("exports a page with a table of contents and an image as a PDF, offline too", async ({ page }) => {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") refused.push(message.text());
  });
  await setUpAdmin(page);
  await newPage(page, "Album");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/toc");
  await page.getByRole("option", { name: /^Table of contents/ }).click();
  await page.keyboard.type("# Beach");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Garden");
  await page.keyboard.press("Enter");
  const toc = page.getByRole("navigation", { name: "Table of contents" });
  await expect(toc.getByRole("link")).toHaveText(["Beach", "Garden"]);
  await page.keyboard.type("/image");
  await page
    .getByRole("option", { name: /^Image/ })
    .first()
    .click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload image").click();
  await (await chooser).setFiles({ name: "beach.png", mimeType: "image/png", buffer: PNG });
  await expect.poll(() => imageLoaded(page)).toBe(true);
  await page.waitForTimeout(500);

  await page.route("**/api/**", (route) => route.abort());
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.locator("[data-export-pdf]").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("[data-pdf-export-run]").click()]);

  expect(download.suggestedFilename()).toBe("Album.pdf");
  const pdf = readFileSync((await download.path())!).toString("latin1");
  expect(pdf.startsWith("%PDF-")).toBe(true);
  // The image, and the table of contents' links to the headings.
  expect(pdf).toMatch(/\/Subtype \/Image/);
  expect(pdf.match(/\/Subtype \/Link/g)?.length).toBeGreaterThanOrEqual(2);
  expect(refused.filter((text) => /Content Security Policy|Refused/.test(text))).toEqual([]);
  await expect(page.getByText("The PDF couldn't be made.")).toHaveCount(0);
});
