import { expect, test } from "@playwright/test";
import { ADMIN, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("makes a version of an edited page and uploads it with who made it", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Journal");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Dear diary");
  await page.waitForTimeout(500);

  // Leaving the app makes the versions due at once, rather than after the pause.
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitForTimeout(300);
  await page.locator("[data-sync]").click();
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const [, space, id] = /\/spaces\/([^/]+)\/pages\/([^/]+)$/.exec(page.url())!;
  // As a string: the end-to-end tests are typed without the DOM.
  const listed = await page.evaluate(`
    fetch("/api/spaces/${space}/versions?page=${id}", {
      headers: { Authorization: "Bearer " + JSON.parse(localStorage.getItem("sodeli.session")).token },
    }).then((response) => response.json())
  `);
  expect(listed).toEqual({
    versions: [
      {
        id: expect.any(String),
        madeAt: expect.any(Number),
        author: ADMIN.name,
        device: expect.stringMatching(/Chrome/),
      },
    ],
  });
});

test("shows a page's versions, each as it was and as what changed", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Plan");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("First draft");
  await page.waitForTimeout(500);
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitForTimeout(300);

  await page.keyboard.press("End");
  await page.keyboard.type(", revised");
  await page.keyboard.press("Enter");
  await page.keyboard.type("A new line");
  await page.waitForTimeout(500);
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitForTimeout(300);
  await page.locator("[data-sync]").click();
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.getByRole("button", { name: "Page history" }).click();
  const versions = page.getByRole("listbox", { name: "Versions" }).getByRole("option");
  await expect(versions).toHaveCount(2);
  await expect(versions.first()).toContainText(ADMIN.name);

  const shown = page.locator("[data-version-page]");
  await expect(shown).toContainText("First draft, revised");
  await expect(shown).toContainText("A new line");
  await page.getByText("Changes", { exact: true }).click();
  await expect(page.locator("[data-change=changed]")).toContainText("First draft, revised");
  await expect(page.locator("[data-change=added]")).toContainText("A new line");

  await versions.nth(1).click();
  await page.getByText("Page", { exact: true }).click();
  await expect(shown).toContainText("First draft");
  await expect(shown).not.toContainText("A new line");

  // Offline, the versions seen are still there.
  await page.keyboard.press("Escape");
  await page.route("**/api/**", (route) => route.abort());
  await page.getByRole("button", { name: "Page history" }).click();
  await expect(page.getByText("The server can't be reached")).toBeVisible();
  await expect(versions).toHaveCount(2);
  await versions.nth(1).click();
  await expect(shown).toContainText("First draft");
});

test("restores a version, and undoes that by restoring the one before", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Essay");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Opening");
  await page.waitForTimeout(500);
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitForTimeout(300);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second thoughts");
  await page.getByRole("textbox", { name: "Title" }).fill("Essay, longer");
  await page.waitForTimeout(500);

  const editor = page.locator(".bn-editor");
  const versions = page.getByRole("listbox", { name: "Versions" }).getByRole("option");
  await page.getByRole("button", { name: "Page history" }).click();
  await expect(versions).toHaveCount(1);
  await page.getByRole("button", { name: "Restore this version" }).click();

  // Into the open page, as changes on top.
  await expect(editor).toContainText("Opening");
  await expect(editor).not.toContainText("Second thoughts");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Essay");

  // The page as it was before restoring is a version: restoring it undoes the restore.
  await page.getByRole("button", { name: "Page history" }).click();
  await expect(versions).toHaveCount(2);
  await versions.first().click();
  await page.getByRole("button", { name: "Restore this version" }).click();
  await expect(editor).toContainText("Second thoughts");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Essay, longer");
});

test("restores a page from the trash with a version from its history", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Letters");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Kept in the history");
  await page.waitForTimeout(500);
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitForTimeout(300);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Added before deleting");
  await page.waitForTimeout(500);

  await page.locator("[data-page]").hover();
  await page.getByRole("button", { name: "Actions for Letters" }).click();
  await page.getByRole("menuitem", { name: "Move to trash" }).click();
  await expect(page.getByText("No pages yet.")).toBeVisible();

  await page.getByRole("button", { name: /Trash/ }).click();
  await page.getByRole("button", { name: "History of Letters" }).click();
  const versions = page.getByRole("listbox", { name: "Versions" }).getByRole("option");
  await expect(versions).toHaveCount(1);
  await page.getByRole("button", { name: "Restore the page with this version" }).click();

  await page.getByRole("navigation").getByRole("link", { name: "Letters" }).click();
  const editor = page.locator(".bn-editor");
  await expect(editor).toContainText("Kept in the history");
  await expect(editor).not.toContainText("Added before deleting");
});
