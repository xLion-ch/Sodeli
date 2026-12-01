import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

// The browser's platform decides Cmd or Ctrl (src/shortcuts/keys.ts), as Playwright's ControlOrMeta does; the web's
// next and previous tab are Ctrl+] and Ctrl+[ on a Mac, Alt+] and Alt+[ elsewhere.
const mod = "ControlOrMeta";
const tabKey = process.platform === "darwin" ? "Control" : "Alt";

function tabs(page: Page) {
  return page.getByRole("tablist", { name: "Open pages" }).getByRole("tab");
}

function title(page: Page) {
  return page.getByRole("textbox", { name: "Title" });
}

test("makes pages and moves between tabs by the keyboard", async ({ page }) => {
  await setUpAdmin(page);

  // A new page, once the space is known as the account's, and a subpage of it, which the tree shows under it.
  await expect(page.getByRole("button", { name: "New page" })).toBeVisible();
  await page.keyboard.press(`${mod}+Alt+N`);
  await expect(page).toHaveURL(/\/pages\//);
  await expect(title(page)).toBeFocused();
  await title(page).fill("Recipes");
  await page.keyboard.press(`${mod}+Alt+Shift+N`);
  await expect(title(page)).toHaveValue("");
  await title(page).fill("Pasta");
  await expect(page.locator('[data-page][data-depth="1"]')).toHaveText("Pasta");

  // Back to Recipes, and forward again.
  await page.keyboard.press(`${mod}+[`);
  await expect(title(page)).toHaveValue("Recipes");
  await page.keyboard.press(`${mod}+]`);
  await expect(title(page)).toHaveValue("Pasta");

  // Tabs: a new one, the previous and next, the first, closed and reopened.
  await page.keyboard.press(`${mod}+Alt+T`);
  await expect(tabs(page)).toHaveText(["Pasta", "Home"]);
  await page.keyboard.press(`${tabKey}+[`);
  await expect(page.getByRole("tab", { name: "Pasta" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press(`${tabKey}+]`);
  await expect(page.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press(`${mod}+1`);
  await expect(title(page)).toHaveValue("Pasta");
  await page.keyboard.press(`${mod}+Alt+W`);
  await expect(tabs(page)).toHaveText(["Home"]);
  await page.keyboard.press(`${mod}+Alt+Shift+T`);
  await expect(tabs(page)).toHaveText(["Pasta", "Home"]);
  await expect(title(page)).toHaveValue("Pasta");
});

test("stars a page, shows its history, the sidebar and the colours by the keyboard", async ({ page }) => {
  await setUpAdmin(page);
  await page.getByRole("button", { name: "New page" }).click();
  await title(page).fill("Garden");

  await page.keyboard.press(`${mod}+Shift+S`);
  await expect(page.getByRole("button", { name: "Remove from favourites" })).toBeVisible();
  await page.keyboard.press(`${mod}+Shift+S`);
  await expect(page.getByRole("button", { name: "Add to favourites" })).toBeVisible();

  await page.keyboard.press(`${mod}+Shift+H`);
  await expect(page.getByRole("dialog", { name: "Page history" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The sidebar hides, the burger brings it back, and so does the key.
  const navbar = page.locator(".mantine-AppShell-navbar");
  await page.keyboard.press(`${mod}+\\`);
  await expect(navbar).not.toBeInViewport();
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await expect(navbar).toBeInViewport();
  await page.keyboard.press(`${mod}+\\`);
  await page.reload();
  await expect(navbar).not.toBeInViewport();
  await page.keyboard.press(`${mod}+\\`);
  await expect(navbar).toBeInViewport();

  // Light and dark, and back to the system's.
  const html = page.locator("html");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "light");
  await page.keyboard.press(`${mod}+Shift+L`);
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "dark");
  await page.keyboard.press(`${mod}+Shift+L`);
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-mantine-color-scheme", "dark");

  // Every shortcut, as this keyboard writes them.
  await page.keyboard.press(`${mod}+/`);
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog.getByRole("row", { name: /^New page/ })).toContainText(
    process.platform === "darwin" ? "⌥⌘N" : "Ctrl+Alt+N",
  );
  // Find too: a database's view searches its rows by it (elsewhere, the browser finds in the page).
  await expect(dialog.getByRole("row", { name: /^Find in the page, or in a database's rows/ })).toContainText(
    process.platform === "darwin" ? "⌘F" : "Ctrl+F",
  );
});

test("ticks a task and leaves the page for the sidebar by the keyboard", async ({ page }) => {
  await setUpAdmin(page);
  await page.getByRole("button", { name: "New page" }).click();
  await title(page).fill("Chores");
  await title(page).press("Enter");
  await page.keyboard.type("[] Water the plants");

  const task = page.locator(".bn-editor").getByRole("checkbox");
  await page.keyboard.press(`${mod}+Enter`);
  await expect(task).toBeChecked();
  await page.keyboard.press(`${mod}+Enter`);
  await expect(task).not.toBeChecked();

  await page.keyboard.press("Escape");
  await expect(page.locator("[data-page]").getByRole("link", { name: "Chores" })).toBeFocused();
});

test("moves through a database's table by the keyboard", async ({ page }) => {
  await setUpAdmin(page);
  await page.getByRole("button", { name: "New database" }).click();
  await title(page).fill("Books");
  const rows = page.locator("[data-database-table] tbody tr");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(rows).toHaveCount(1);

  // The new row's title is being edited: Mod+Enter adds another below, whose title takes the focus.
  await page.keyboard.type("Dune");
  await page.keyboard.press(`${mod}+Enter`);
  await expect(rows).toHaveCount(2);
  await page.keyboard.type("Emma");

  // Escape stops editing; arrows move; Enter edits.
  await page.keyboard.press("Escape");
  await expect(page.locator('td[data-cell="1:0"]')).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator('td[data-cell="0:0"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.type(" Messiah");
  await page.keyboard.press("Enter");
  await expect(rows.first().locator("[data-row-title]")).toHaveText("Dune Messiah");

  // Space opens the row's page.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press(" ");
  await expect(title(page)).toHaveValue("Emma");
});
