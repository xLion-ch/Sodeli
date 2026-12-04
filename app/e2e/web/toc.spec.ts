import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("sets a table of contents' title, layers and numbers, and numbers the page's headings", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Guide");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/table of contents");
  await page.keyboard.press("Enter");
  await page.locator(".bn-editor [data-content-type='paragraph']").last().click();
  for (const line of ["# Setup", "## Server", "# Usage"]) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
  }

  const toc = page.locator("[data-toc]");
  await expect(toc.getByRole("link")).toHaveText(["Setup", "Server", "Usage"]);

  await toc.hover();
  await toc.getByRole("button", { name: "Table of contents settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Table of contents settings" });
  await dialog.getByRole("textbox", { name: "Title" }).fill("Contents");
  await dialog.getByRole("combobox", { name: "Levels" }).click();
  await page.getByRole("option", { name: "1", exact: true }).click();
  await dialog.getByRole("switch", { name: "Number the entries" }).check();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(toc.locator("[data-toc-title]")).toHaveText("Contents");
  await expect(toc.getByRole("link")).toHaveText(["1Setup", "2Usage"]);

  // The page's own headings, numbered.
  await page.getByRole("button", { name: "Page options" }).click();
  await page.getByRole("menuitem", { name: "Number headings" }).click();
  const server = page.locator(".bn-editor h2").filter({ hasText: "Server" });
  await expect
    .poll(() =>
      server.evaluate((element) => element.ownerDocument.defaultView!.getComputedStyle(element, "::before").content),
    )
    .toBe('"1.1  "');

  // Kept, after a reload too.
  await page.reload();
  await expect(page.locator("[data-toc] [data-toc-title]")).toHaveText("Contents");
  await expect(page.locator("[data-toc]").getByRole("link")).toHaveText(["1Setup", "2Usage"]);
  // The page's first block, not selected as it opens.
  await expect(page.locator(".bn-editor .ProseMirror-selectednode")).toHaveCount(0);
});
