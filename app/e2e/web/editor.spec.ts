import { expect, type Page, test } from "@playwright/test";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

/** The editor's blocks, as their type and text: a code block's, not its language menu's. */
async function blocks(page: Page): Promise<string[]> {
  const rows = await page.locator(".bn-editor [data-content-type]").all();
  return Promise.all(
    rows.map(async (row) => {
      const text = await row.evaluate((element) => {
        const copy = element.cloneNode(true) as typeof element;
        for (const select of copy.querySelectorAll("select")) select.remove();
        return copy.textContent ?? "";
      });
      return `${await row.getAttribute("data-content-type")}: ${text.trim()}`;
    }),
  );
}

test("keeps a page's blocks on the device, and syncs them to another", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await setUpAdmin(page);
  await newPage(page, "Groceries");

  await page.locator(".bn-editor").click();
  await page.keyboard.type("# Today");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Bread");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Milk");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Pay");

  const expected = ["heading: Today", "bulletListItem: Bread", "bulletListItem: Milk", "checkListItem: Pay"];
  await expect.poll(() => blocks(page)).toEqual(expect.arrayContaining(expected));

  // Saved as it's typed: a reload reads it back from the local store.
  await page.waitForTimeout(500);
  await page.reload();
  await expect.poll(() => blocks(page)).toEqual(expect.arrayContaining(expected));
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.getByRole("navigation").getByRole("link", { name: "Groceries" }).click();
  await expect.poll(() => blocks(other)).toEqual(expect.arrayContaining(expected));

  expect(errors).toEqual([]);
});

test("inserts blocks from the slash menu and by Markdown shortcuts", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Blocks");
  await page.locator(".bn-editor").click();

  // The slash menu, filtered by what's typed after "/".
  const slash = async (query: string, item: string) => {
    await page.keyboard.type(`/${query}`);
    await page.getByRole("option", { name: item }).first().click();
  };
  await page.keyboard.type("/");
  await expect(page.getByRole("option", { name: /Callout/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Emoji/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");

  await slash("toggle", "Toggle List");
  await page.keyboard.type("Details");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await slash("callout", "Callout");
  await page.keyboard.type("Remember this");
  await page.keyboard.press("Enter");
  // A line here, a new sheet in a PDF.
  await slash("page break", "Page Break");
  await expect(page.locator('.bn-editor [data-content-type="pageBreak"]')).toBeVisible();

  // Markdown shortcuts.
  await page.keyboard.type("1. First");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("> Quoted");
  await page.keyboard.press("Enter");
  await page.keyboard.type("---");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```js ");
  await page.keyboard.type("let x = 1;");

  await expect
    .poll(() => blocks(page))
    .toEqual([
      "toggleListItem: Details",
      "callout: Remember this",
      "pageBreak: ",
      "numberedListItem: First",
      "quote: Quoted",
      "divider: ",
      "codeBlock: let x = 1;",
    ]);

  // A callout's icon switches its kind.
  await page.getByRole("button", { name: "Change the callout's kind" }).click();
  await expect(page.locator("[data-callout]")).toHaveAttribute("data-callout", "tip");
});

test("takes in changes from another tab and another device while the page is open", async ({ page, browser }) => {
  await setUpAdmin(page);
  await newPage(page, "Shared");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("First line");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // Another tab of the same browser: the local store tells it at once.
  const tab = await page.context().newPage();
  await tab.goto(page.url());
  await expect.poll(() => blocks(tab)).toEqual(["paragraph: First line"]);
  await tab.locator(".bn-editor [data-content-type]").first().click();
  await tab.keyboard.press("End");
  await tab.keyboard.press("Enter");
  await tab.keyboard.type("From the tab");
  await expect.poll(() => blocks(page)).toEqual(["paragraph: First line", "paragraph: From the tab"]);
  await tab.close();
  await page.locator("[data-sync]").click();
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // Another device: its changes come with the next pull, here on a click on the sync status.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.getByRole("navigation").getByRole("link", { name: "Shared" }).click();
  await expect.poll(() => blocks(other)).toEqual(["paragraph: First line", "paragraph: From the tab"]);
  await other.locator(".bn-editor [data-content-type]").first().click();
  await other.keyboard.press("End");
  await other.keyboard.type(", edited elsewhere");
  // Saved a moment after typing, then pushed.
  await other.waitForTimeout(500);
  await other.locator("[data-sync]").click();
  await expect(other.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.locator("[data-sync]").click();
  await expect.poll(() => blocks(page)).toEqual(["paragraph: First line, edited elsewhere", "paragraph: From the tab"]);
});

test("links to another page with a block of its own, from the slash menu or by typing [[", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Packing list");
  await newPage(page, "Trip");
  await page.locator(".bn-editor").click();

  await page.keyboard.type("/link to");
  await page.getByRole("option", { name: /^Link to page/ }).click();
  await expect(page.getByRole("option", { name: /^Link to page/ })).toHaveCount(0);
  await page.keyboard.type("Pack");
  await page.getByRole("option", { name: "Packing list" }).click();
  await expect(page.locator("[data-link-to-page]")).toHaveText("Packing list");

  await page.locator(".bn-editor").press("ControlOrMeta+End");
  await page.keyboard.type("[[");
  await expect(page.getByRole("option", { name: "Packing list" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Trip" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-link-to-page]")).toHaveCount(2);
  await expect
    .poll(() => blocks(page))
    .toEqual(["linkToPage: Packing list", "linkToPage: Packing list", "paragraph: "]);

  // In the text too, as "@" does.
  await page.keyboard.type("See /inline link");
  await page.getByRole("option", { name: "Inline link to page" }).click();
  await expect(page.getByRole("option", { name: "Inline link to page" })).toHaveCount(0);
  await page.keyboard.type("Pack");
  await page.getByRole("option", { name: "Packing list" }).click();
  await expect(page.locator(".bn-editor [data-content-type=paragraph] [data-page-link]")).toHaveText("Packing list");
  await expect(page.locator(".bn-editor [data-content-type=paragraph]").first()).toHaveText("See Packing list ");

  // It follows the page's title, opens it, and the page lists Trip as linking to it.
  await page.locator("[data-page][data-depth]").getByRole("link", { name: "Packing list" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Packing");
  await page.locator("[data-page][data-depth]").getByRole("link", { name: "Trip" }).click();
  await expect(page.locator("[data-link-to-page]").first()).toHaveText("Packing");
  await page.locator("[data-link-to-page]").first().click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Packing");
  await expect(page.locator("[data-linked-from]")).toContainText("Trip");
});

test("indents and outdents every selected line with Tab and Shift+Tab, as one", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Lists");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- One");
  for (const text of ["Two", "Three", "Four"]) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(text);
  }
  const nested = page.locator(".bn-editor .bn-block-group .bn-block-group [data-content-type=bulletListItem]");
  await expect(nested).toHaveCount(0);

  // From the middle of "Three" back into "Two".
  await page.keyboard.press("ArrowUp");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Tab");
  await expect(nested).toHaveText(["Two", "Three"]);
  await page.keyboard.press("Shift+Tab");
  await expect(nested).toHaveCount(0);

  // A line alone, as before.
  await page.locator(".bn-editor [data-content-type=bulletListItem]", { hasText: "Four" }).click();
  await page.keyboard.press("Tab");
  await expect(nested).toHaveText(["Four"]);
});

test("copies or cuts the cursor's line with nothing selected, and pastes it above the cursor's", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await setUpAdmin(page);
  await newPage(page, "Chores");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Prune");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Rake");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Water the **tulips** ");
  await expect
    .poll(() => blocks(page))
    .toEqual(["paragraph: Prune", "paragraph: Rake", "checkListItem: Water the tulips"]);

  // In the task's text, then down in "Rake": the task goes above it, as a task, the cursor stays in "Rake".
  await page.locator(".bn-editor [data-content-type=checkListItem]").getByText("Water").click();
  await page.keyboard.press("ControlOrMeta+c");
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe("* [ ] Water the **tulips**");
  await page.locator(".bn-editor [data-content-type=paragraph]", { hasText: "Rake" }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+v");
  await expect
    .poll(() => blocks(page))
    .toEqual([
      "paragraph: Prune",
      "checkListItem: Water the tulips",
      "paragraph: Rake",
      "checkListItem: Water the tulips",
    ]);
  await expect(page.locator(".bn-editor [data-content-type=checkListItem] strong")).toHaveText(["tulips", "tulips"]);
  await page.keyboard.type("d");
  await expect.poll(() => blocks(page)).toContain("paragraph: Raked");

  // Cutting "Raked" takes it out, the cursor goes to the start of the line after it, and pasting puts it back above.
  await page.keyboard.press("ControlOrMeta+x");
  await expect
    .poll(() => blocks(page))
    .toEqual(["paragraph: Prune", "checkListItem: Water the tulips", "checkListItem: Water the tulips"]);
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe("Raked");
  await page.keyboard.press("ControlOrMeta+v");
  await page.keyboard.type("Now ");
  await expect
    .poll(() => blocks(page))
    .toEqual([
      "paragraph: Prune",
      "checkListItem: Water the tulips",
      "paragraph: Raked",
      "checkListItem: Now Water the tulips",
    ]);

  // With text selected, copying and pasting are as ever.
  await page.locator(".bn-editor [data-content-type=paragraph]", { hasText: "Prune" }).dblclick();
  await page.keyboard.press("ControlOrMeta+c");
  await page.locator(".bn-editor [data-content-type=paragraph]", { hasText: "Raked" }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+v");
  await expect.poll(() => blocks(page)).toContain("paragraph: RakedPrune");
});

test("shows inline code as a slight badge", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Snippets");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Run `npm test` now");
  const code = page.locator(".bn-editor .bn-inline-content code");
  await expect(code).toHaveText("npm test");
  await expect(code).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(code).toHaveCSS("border-radius", "4px");
});

test("keeps headings smaller than the page's title", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Outline");
  await page.keyboard.press("Enter");
  await page.keyboard.type("# Big");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Middle");
  await page.keyboard.press("Enter");
  await page.keyboard.type("### Small");
  await expect(page.locator(".bn-editor [data-content-type=heading]")).toHaveCount(3);
  // The title's size, then the headings', once BlockNote's transition of their size is over.
  const sizes = () =>
    page.evaluate(`[
      document.querySelector('textarea[aria-label="Title"]'),
      ...document.querySelectorAll(".bn-editor [data-content-type=heading]"),
    ].map((element) => parseFloat(getComputedStyle(element).fontSize))`) as Promise<number[]>;
  await expect
    .poll(async () => {
      const [title, h1, h2, h3] = await sizes();
      return title! > h1! && h1! > h2! && h2! > h3!;
    })
    .toBe(true);
});

test("keeps what was typed just before the page was reloaded or closed", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Notes");
  await page.locator(".bn-editor").click();
  for (const word of ["Alpha", "Bravo", "Charlie", "Delta"]) {
    await page.keyboard.type(` ${word}`, { delay: 5 });
    // Straight away: before the editor's save, or while it runs.
    await page.reload();
    await expect(page.locator(".bn-editor")).toContainText(word);
    await page.locator(".bn-editor [data-content-type=paragraph]").first().click();
    await page.keyboard.press("End");
  }
  await expect(page.locator(".bn-editor")).toContainText("Alpha Bravo Charlie Delta");
});

test("turns a block into another type from its six dots", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Notes");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Plan the garden");

  const turnInto = async (type: string) => {
    // Once BlockNote's transition of a heading's size is over: Playwright scrolls the page to hover what still moves.
    await expect.poll(() => page.evaluate<number>("document.getAnimations().length")).toBe(0);
    await page.locator(".bn-editor [data-content-type]").first().hover();
    await page.locator(".bn-side-menu [draggable]").first().click();
    // The block menu opens beside the sidebar, which would take a real pointer: the keyboard opens its submenu.
    await page.getByRole("menuitem", { name: "Turn into" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.getByRole("menuitem", { name: type, exact: true }).dispatchEvent("click");
  };
  await turnInto("Heading 1");
  await expect.poll(() => blocks(page)).toEqual(["heading: Plan the garden"]);
  await turnInto("Callout");
  await expect.poll(() => blocks(page)).toEqual(["callout: Plan the garden"]);
});
