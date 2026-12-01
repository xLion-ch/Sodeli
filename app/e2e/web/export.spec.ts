import { expect, type Page, test } from "@playwright/test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string, text: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.locator(".bn-editor").click();
  await page.keyboard.type(text);
  await page.waitForTimeout(400);
}

test("downloads a page as Markdown, and everything as a ZIP, offline too", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes", "## Soups");
  await page.route("**/api/**", (route) => route.abort());

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "This page", exact: true }).first().click(),
  ]);
  expect(download.suggestedFilename()).toBe("Recipes.md");
  expect(readFileSync((await download.path())!, "utf8")).toBe("# Recipes\n\n## Soups\n");

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [all] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "Everything" }).click(),
  ]);
  expect(all.suggestedFilename()).toBe("Sodeli.zip");
  // A ZIP starts with its first file's header, and holds the page under the space's folder.
  const zip = readFileSync((await all.path())!);
  expect(zip.subarray(0, 4).toString("hex")).toBe("504b0304");
  expect(zip.toString("utf8")).toContain("Personal/Recipes.md");
});

test("exports every block the editor makes as the Markdown it should be", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Other", "Linked to");
  await newPage(page, "All blocks", "");
  const type = (text: string) => page.keyboard.type(text);
  const press = (key: string) => page.keyboard.press(key);
  const slash = async (query: string, item: string) => {
    await type(`/${query}`);
    await page.getByRole("option", { name: item }).first().click();
  };

  await type("# Heading");
  await press("Enter");
  await type("Plain ");
  await press("ControlOrMeta+b");
  await type("bold");
  await press("ControlOrMeta+b");
  await type(" and ");
  await press("ControlOrMeta+i");
  await type("italic");
  await press("ControlOrMeta+i");
  await type(", see @Oth");
  await page.getByRole("option", { name: "Other" }).click();
  await press("Enter");
  await type("- Bullet");
  await press("Enter");
  await press("Enter");
  await type("1. Number");
  await press("Enter");
  await press("Enter");
  await type("[] Task");
  await press("Enter");
  await press("Enter");
  await type("> Quote");
  await press("Enter");
  await slash("callout", "Callout");
  await type("Note");
  await press("Enter");
  await slash("toggle", "Toggle List");
  await type("More");
  await press("Enter");
  await press("Enter");
  await type("---");
  await press("Enter");
  await type("```python ");
  await type("print(1)");
  await page.waitForTimeout(500);

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "This page", exact: true }).first().click(),
  ]);
  expect(readFileSync((await download.path())!, "utf8")).toBe(
    [
      "# All blocks",
      "",
      "# Heading",
      "",
      // Other isn't in this export: its link keeps its title.
      "Plain **bold** and *italic*, see Other",
      "",
      "- Bullet",
      "",
      "1. Number",
      "",
      "- [ ] Task",
      "",
      "> Quote",
      "",
      "> ℹ️ Note",
      "",
      "<details>",
      "<summary>More</summary>",
      "</details>",
      "",
      "---",
      "",
      "```python",
      "print(1)",
      "```",
      "",
    ].join("\n"),
  );
});

test("imports its own export: pages with subpages, links between them, callouts and toggles", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes", "See ");
  const recipes = page.url();
  await page.locator("[data-page]").hover();
  await page.getByRole("button", { name: "Actions for Recipes" }).click();
  await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill("Soup");
  const soup = page.url();

  await page.goto(recipes);
  await page.locator(".bn-editor [data-content-type]").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type("@Sou");
  await page.getByRole("option", { name: "Soup" }).click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("/callout");
  await page.getByRole("option", { name: "Callout" }).first().click();
  await page.keyboard.type("Hot");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/toggle");
  await page.getByRole("option", { name: "Toggle List" }).first().click();
  await page.keyboard.type("Secret");
  await page.waitForTimeout(500);

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "This page and its subpages" }).first().click(),
  ]);

  await page.locator("[data-import-input]").setInputFiles({
    name: "Recipes.zip",
    mimeType: "application/zip",
    buffer: readFileSync((await download.path())!),
  });

  // A second Recipes, opened at once, with its blocks.
  await expect(page.locator("[data-page][data-depth='0']")).toHaveCount(2);
  await expect(page).not.toHaveURL(recipes);
  const editor = page.locator(".bn-editor");
  await expect(editor.locator("[data-content-type=callout]")).toContainText("Hot");
  await expect(editor.locator("[data-content-type=toggleListItem]")).toContainText("Secret");

  // Its link leads to its own Soup, not the first one.
  const link = editor.locator("[data-page-link]");
  await expect(link).toHaveText("Soup");
  await link.click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Soup");
  await expect(page).not.toHaveURL(soup);
});

test("imports a folder: its folders become pages, its other files are left out", async ({ page }) => {
  await setUpAdmin(page);
  const root = join(mkdtempSync(join(tmpdir(), "sodeli-import-")), "Notes");
  mkdirSync(join(root, "Work", "Old"), { recursive: true });
  mkdirSync(join(root, "Photos"), { recursive: true });
  writeFileSync(join(root, "Ideas.md"), "# Ideas\n\nMany ideas");
  writeFileSync(join(root, "Work", "Plan.md"), "# Plan\n\nFirst this");
  writeFileSync(join(root, "Work", "Old", "notes.txt"), "Not Markdown");
  writeFileSync(join(root, "Photos", "beach.jpg"), "Not a picture");

  await page.getByRole("button", { name: "Import Markdown" }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("menuitem", { name: "A folder…" }).click(),
  ]);
  await chooser.setFiles(root);

  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Notes");
  const tree = page.locator("[data-page]");
  await tree.filter({ hasText: "Notes" }).getByRole("button", { name: "Show subpages" }).click();
  await tree.filter({ hasText: "Work" }).getByRole("button", { name: "Show subpages" }).click();
  for (const title of ["Notes", "Ideas", "Photos", "Work", "Plan", "Old"]) {
    await expect(tree.filter({ hasText: title }).first()).toBeVisible();
  }
  await expect(tree.filter({ hasText: "beach" })).toHaveCount(0);
  await expect(tree.filter({ hasText: "notes.txt" })).toHaveCount(0);
});
