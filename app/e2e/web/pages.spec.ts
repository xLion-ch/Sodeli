import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** The sidebar's tree, as the titles of its rows, top to bottom, each indented by its depth. */
async function tree(page: Page): Promise<string[]> {
  const rows = await page.locator("[data-page]").all();
  return Promise.all(
    rows.map(async (row) => {
      const depth = Number(await row.getAttribute("data-depth"));
      return "  ".repeat(depth) + (await row.getByRole("link").textContent());
    }),
  );
}

async function newPage(page: Page, title: string): Promise<void> {
  const urlBefore = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(urlBefore);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

function row(page: Page, title: string) {
  return page.locator("[data-page]").filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

test("creates, renames, moves, trashes and restores pages", async ({ page }) => {
  await setUpAdmin(page);
  await expect(page.getByText("No pages yet.")).toBeVisible();

  await newPage(page, "Recipes");
  await newPage(page, "Travel");
  await expect.poll(() => tree(page)).toEqual(["Recipes", "Travel"]);

  // A subpage, from the row's menu, renamed in the tree.
  await row(page, "Recipes").hover();
  await page.getByRole("button", { name: "Actions for Recipes" }).click();
  await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill("Soup");
  await expect.poll(() => tree(page)).toEqual(["Recipes", "  Soup", "Travel"]);

  await row(page, "Soup").hover();
  await page.getByRole("button", { name: "Actions for Soup" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Title" }).first().fill("Soups");
  await page.keyboard.press("Enter");
  await expect.poll(() => tree(page)).toEqual(["Recipes", "  Soups", "Travel"]);

  // Dragged onto the upper edge of a row goes before it, onto its middle inside it.
  await row(page, "Travel").dragTo(row(page, "Recipes"), { targetPosition: { x: 40, y: 2 } });
  await expect.poll(() => tree(page)).toEqual(["Travel", "Recipes", "  Soups"]);
  await row(page, "Travel").dragTo(row(page, "Soups"), { targetPosition: { x: 40, y: 14 } });
  await expect.poll(() => tree(page)).toEqual(["Recipes", "  Soups", "    Travel"]);

  // Into the trash with its subpages, and back.
  await row(page, "Recipes").hover();
  await page.getByRole("button", { name: "Actions for Recipes" }).click();
  await page.getByRole("menuitem", { name: "Move to trash" }).click();
  await expect(page.getByText("No pages yet.")).toBeVisible();

  await page.getByRole("button", { name: /Trash/ }).click();
  await page.getByRole("button", { name: "Restore Recipes" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => tree(page)).toEqual(["Recipes", "  Soups", "    Travel"]);

  // It all stays after a reload: it's in the local store.
  await page.reload();
  await expect.poll(() => tree(page)).toEqual(["Recipes", "  Soups", "    Travel"]);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // Into the trash again, and deleted from it for good, with its subpages: gone after a reload too.
  await row(page, "Recipes").hover();
  await page.getByRole("button", { name: "Actions for Recipes" }).click();
  await page.getByRole("menuitem", { name: "Move to trash" }).click();
  await page.getByRole("button", { name: /Trash/ }).click();
  await page.getByRole("button", { name: "Delete Recipes for good" }).click();
  await page.getByRole("button", { name: "Delete for good", exact: true }).click();
  await expect(page.getByText("The trash is empty.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("No pages yet.")).toBeVisible();
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await page.reload();
  await expect(page.getByText("No pages yet.")).toBeVisible();
  await page.getByRole("button", { name: /Trash/ }).click();
  await expect(page.getByText("The trash is empty.")).toBeVisible();
});

test("moves on from the title into the content with Enter", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Groceries");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Milk");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Groceries");
  await expect(page.locator(".bn-editor .bn-block-content").first()).toHaveText("Milk");

  // Before a first block without text, a new paragraph.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("---");
  await expect(page.locator(".bn-editor [data-content-type=divider]")).toBeVisible();
  await page.getByRole("textbox", { name: "Title" }).click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Eggs");
  await expect(page.locator(".bn-editor .bn-block-content").first()).toHaveText("Eggs");
  await expect(page.locator(".bn-editor .bn-block-content").nth(1)).toHaveAttribute("data-content-type", "divider");
});

test("scrolls a page's end up to a quarter of the screen's height, and a click below writes on at its end", async ({
  page,
}) => {
  await setUpAdmin(page);
  await newPage(page, "Long");
  await page.keyboard.press("Enter");
  for (let line = 1; line <= 30; line++) {
    await page.keyboard.type(`Line ${line}`);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.type("The end");
  await page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)");
  const end = page.locator(".bn-editor .bn-block-content").last();
  await expect(end).toHaveText("The end");
  const share = await end.evaluate(
    (element) => element.getBoundingClientRect().bottom / element.ownerDocument.defaultView!.innerHeight,
  );
  expect(share).toBeGreaterThan(0.2);
  expect(share).toBeLessThan(0.3);

  // A click below goes on writing on a new line at the end, wherever it is; a second one keeps to that line.
  const blocks = page.locator(".bn-editor .bn-block-content");
  await page.getByRole("textbox", { name: "Title" }).click();
  await page.locator("[data-page-end]").click({ position: { x: 5, y: 200 } });
  await page.keyboard.type("Next");
  await expect(blocks.nth(-2)).toHaveText("The end");
  await expect(blocks.last()).toHaveText("Next");
  await page.locator("[data-page-end]").click();
  await page.locator("[data-page-end]").click({ position: { x: 5, y: 5 } });
  await page.keyboard.type("Again");
  await expect(blocks.nth(-2)).toHaveText("Next");
  await expect(blocks.last()).toHaveText("Again");
  await expect(blocks).toHaveCount(33);
});

test("shows the path to the page, each ancestor a link, and goes back and forward", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Recipes");
  await row(page, "Recipes").hover();
  await page.getByRole("button", { name: "Actions for Recipes" }).click();
  await page.getByRole("menuitem", { name: "Add a subpage" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill("Soups");

  const path = page.locator("[data-page-path]");
  await expect(path.getByRole("link")).toHaveText(["Recipes"]);
  await expect(path.locator("[aria-current=page]")).toHaveText("Soups");

  await path.getByRole("link", { name: "Recipes" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Recipes");
  await expect(path.getByRole("link")).toHaveCount(0);

  await path.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Soups");
  await path.getByRole("button", { name: "Forward" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Recipes");
});
