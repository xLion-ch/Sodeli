import { expect, type Page, test } from "@playwright/test";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

/** Pastes text as the clipboard holds it when copied from a text editor: plain text alone. */
async function pasteText(page: Page, text: string): Promise<void> {
  await page.evaluate(`(() => {
    const data = new DataTransfer();
    data.setData("text/plain", ${JSON.stringify(text)});
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  })()`);
}

const MARKDOWN = "| Fruit | Price |\n| --- | --- |\n| Apples | 3 |\n| Pears | 4 |";

test("makes tables from the slash menu and from pasted Markdown, which sync", async ({ page, browser }) => {
  await setUpAdmin(page);
  await newPage(page, "Prices");
  await page.keyboard.press("Enter");
  const tables = page.locator(".bn-editor [data-content-type=table]");

  // Markdown pasted from elsewhere.
  await pasteText(page, MARKDOWN);
  await expect(tables).toHaveCount(1);
  await expect(tables.first().locator("tr")).toHaveCount(3);
  await expect(tables.first().locator("tr").nth(1)).toHaveText("Apples3");

  // The slash menu's, below it.
  await page.locator(".bn-editor .bn-trailing-block").click();
  await page.keyboard.type("/table");
  await page.getByRole("option", { name: /^Table(?! of)/ }).click();
  await expect(tables).toHaveCount(2);
  await page.keyboard.type("Hello");
  await expect(tables.nth(1).locator("td, th").first()).toHaveText("Hello");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // Another device has them, found by their text too.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.getByRole("navigation").getByRole("link", { name: "Prices" }).click();
  await expect(other.locator(".bn-editor [data-content-type=table]")).toHaveCount(2);
  await other.getByRole("button", { name: "Search" }).click();
  await other.getByRole("textbox", { name: "Search" }).fill("pears");
  await expect(other.getByRole("option", { name: /Prices/ })).toBeVisible();
});

test("imports a Markdown table as a table", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Start");
  await page.locator("[data-import-input]").setInputFiles({
    name: "Fruit.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(`# Fruit\n\nIn season:\n\n${MARKDOWN}\n`),
  });
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Fruit");
  const table = page.locator(".bn-editor [data-content-type=table]");
  await expect(table.locator("tr")).toHaveCount(3);
  await expect(table.locator("tr").first()).toHaveText("FruitPrice");
});
