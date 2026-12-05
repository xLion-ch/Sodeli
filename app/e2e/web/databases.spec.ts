import { expect, type Page, test } from "@playwright/test";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** A 1 × 1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function newDatabase(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New database" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

/** Adds a property of a type, by its name. */
async function addProperty(page: Page, name: string, type: string): Promise<void> {
  await page.getByRole("button", { name: "Add a property" }).click();
  const dropdown = page.locator(".mantine-Popover-dropdown");
  await dropdown.getByRole("textbox", { name: "Name" }).fill(name);
  await dropdown.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
  await dropdown.getByRole("textbox", { name: "Name" }).press("Escape");
  await expect(dropdown).toHaveCount(0);
}

/** Adds a row by its title, the last of the table. */
async function addRow(page: Page, title: string): Promise<void> {
  const rows = page.locator("[data-database-table] tbody tr");
  const count = await rows.count();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(rows).toHaveCount(count + 1);
  await rows.last().getByRole("textbox", { name: "Name" }).fill(title);
}

test("makes a database with typed properties and rows, which another device gets too", async ({ page, browser }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Select");
  await addProperty(page, "Done", "Checkbox");
  await addProperty(page, "Estimate", "Number");
  await addRow(page, "Plant tulips");
  await addRow(page, "Prune roses");

  const tulips = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await tulips.getByRole("button", { name: "Status" }).click();
  await page.getByRole("textbox", { name: "Find or create an option" }).fill("Doing");
  await page.keyboard.press("Enter");
  await expect(tulips.getByText("Doing")).toBeVisible();
  await page.keyboard.press("Escape");
  await tulips.getByRole("checkbox", { name: "Done" }).check();
  await tulips.getByRole("textbox", { name: "Estimate" }).fill("2.5");

  // Rows aren't in the sidebar's tree, the database is.
  await expect(page.getByRole("treeitem")).toHaveCount(1);

  // A row opens as a page, with its properties above its blocks.
  await tulips.getByRole("button", { name: "Actions for Plant tulips" }).click();
  await page.getByRole("menuitem", { name: "Open as a page" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Plant tulips");
  const properties = page.locator("[data-row-properties]");
  await expect(properties.getByText("Doing")).toBeVisible();
  await expect(properties.getByRole("checkbox", { name: "Done" })).toBeChecked();
  await expect(properties.getByRole("textbox", { name: "Estimate" })).toHaveValue("2.5");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Bulbs in October.");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.locator("[data-page][data-depth]").getByRole("link", { name: "Tasks" }).click();
  const theirs = other.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await expect(theirs.getByText("Doing")).toBeVisible();
  await expect(theirs.getByRole("checkbox", { name: "Done" })).toBeChecked();
  await expect(theirs.getByRole("textbox", { name: "Estimate" })).toHaveValue("2.5");
  await expect(other.locator('[data-database-table] tbody tr[data-row="Prune roses"]')).toBeVisible();
});

test("adds a property on a row's page, and changes its settings there", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addRow(page, "Plant tulips");
  const row = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await row.getByRole("button", { name: "Actions for Plant tulips" }).click();
  await page.getByRole("menuitem", { name: "Open as a page" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Plant tulips");

  // A database without properties still offers to add one on a row's page.
  const properties = page.locator("[data-row-properties]");
  await properties.getByRole("button", { name: "Add a property" }).click();
  const dropdown = page.locator(".mantine-Popover-dropdown");
  await dropdown.getByRole("textbox", { name: "Name" }).fill("Status");
  await dropdown.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Select", exact: true }).click();
  await dropdown.getByRole("textbox", { name: "Name" }).press("Escape");
  await expect(dropdown).toHaveCount(0);

  await properties.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("textbox", { name: "Find or create an option" }).fill("Doing");
  await page.keyboard.press("Enter");
  await expect(properties.getByText("Doing")).toBeVisible();
  await page.keyboard.press("Escape");

  // Its name opens its settings, as a column's header does.
  await properties.getByRole("button", { name: "Settings of Status" }).click();
  await expect(
    page.locator(".mantine-Popover-dropdown").getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue("Status");
});

test("searches a view's rows by their titles and cells", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Garden");
  await addProperty(page, "Notes", "Text");
  await addRow(page, "Plant tulips");
  await addRow(page, "Prune roses");
  const rows = page.locator("[data-database-table] tbody tr");
  await rows.last().getByRole("textbox", { name: "Notes" }).fill("Before the frost");

  await page.getByRole("button", { name: "Search rows" }).click();
  const search = page.getByRole("textbox", { name: "Search rows" });
  await search.fill("tulips");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute("data-row", "Plant tulips");
  await search.fill("FROST");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute("data-row", "Prune roses");
  await search.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(rows).toHaveCount(2);
});

test("keeps images and files in cells, shown as pictures and names, on another device too", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  await newDatabase(page, "Plants");
  await addProperty(page, "Photos", "Images");
  await addProperty(page, "Manuals", "Files");
  await addRow(page, "Tulips");
  const row = page.locator('[data-database-table] tbody tr[data-row="Tulips"]');

  await row.getByRole("button", { name: "Photos" }).click();
  let chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add images" }).click();
  await (await chooser).setFiles({ name: "tulips.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator("[data-cell-file='tulips.png']")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row.locator("[data-cell-images] img")).toHaveAttribute("alt", "tulips.png");

  await row.getByRole("button", { name: "Manuals" }).click();
  chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add files" }).click();
  await (await chooser).setFiles({ name: "care.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await page.keyboard.press("Escape");
  await expect(row.locator("[data-cell-files]")).toHaveText("care.pdf");

  // A gallery shows each row's first picture, large; a row without one, nothing.
  await addRow(page, "Roses");
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Gallery" }).click();
  await expect(page.locator("[data-gallery-card='Tulips'] img").first()).toHaveAttribute("alt", "tulips.png");
  await expect(page.locator("[data-gallery-card='Roses'] [data-no-picture]")).toBeVisible();
  // The image it goes by is a button like the filters', and its menu picks another.
  await page.getByRole("button", { name: "Image: Photos" }).click();
  await expect(page.getByRole("menuitem", { name: "Photos" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Table", exact: true }).click();

  // On the row's page, larger.
  await row.getByRole("button", { name: "Actions for Tulips" }).click();
  await page.getByRole("menuitem", { name: "Open as a page" }).click();
  await expect(page.locator("[data-row-properties] [data-cell-images] img")).toHaveAttribute("alt", "tulips.png");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.locator("[data-page][data-depth]").getByRole("link", { name: "Plants" }).click();
  const theirs = other.locator('[data-database-table] tbody tr[data-row="Tulips"]');
  await expect(theirs.locator("[data-cell-images] img")).toHaveAttribute("src", /^blob:/);
  await expect(theirs.locator("[data-cell-files]")).toHaveText("care.pdf");
});

test("opens a row's page from its name in every view, and renames it in the table", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Garden");
  // A select property, which a board groups by.
  await addProperty(page, "Colour", "Select");
  await addRow(page, "Tulips");
  const title = page.getByRole("textbox", { name: "Title" });
  const row = page.locator('[data-database-table] tbody tr[data-row="Tulips"]');
  // A new row's title is being edited, until Enter.
  await page.keyboard.press("Enter");
  await row.getByRole("button", { name: "Rename Tulips" }).click();
  await row.getByRole("textbox", { name: "Name" }).fill("Red tulips");
  await page.keyboard.press("Enter");
  await page.locator("[data-database-table] [data-row-title]").getByText("Red tulips").click();
  await expect(title).toHaveValue("Red tulips");
  await page.goBack();

  for (const [layout, view] of [
    ["Board", "[data-board]"],
    ["List", "[data-list]"],
    ["Gallery", "[data-gallery]"],
  ] as const) {
    await page.getByRole("button", { name: "Add a view" }).click();
    await page.getByRole("menuitem", { name: layout }).click();
    // The row is clicked in the new view, once the menu has closed.
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.locator(view).getByText("Red tulips").first().click();
    await expect(title).toHaveValue("Red tulips");
    await page.goBack();
  }
});

test("types a date's start and end times, digit by digit", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Meetings");
  await addProperty(page, "When", "Date");
  await addRow(page, "Planning");
  const row = page.locator('[data-database-table] tbody tr[data-row="Planning"]');
  await row.getByRole("button", { name: "When" }).click();
  await page.locator(".mantine-DatePicker-day:not([data-outside])").filter({ hasText: /^15$/ }).first().click();
  for (const name of ["Include time", "End date"]) {
    const toggle = page.getByRole("switch", { name });
    await expect(toggle).toBeEnabled();
    await toggle.click();
    await expect(toggle).toBeChecked();
  }

  // Each digit goes on where the one before it stopped, while the times are saved as they're typed.
  const start = page.getByLabel("Start time");
  await start.click({ position: { x: 12, y: 10 } });
  await page.keyboard.type("0915A");
  await expect(start).toHaveValue("09:15");
  const end = page.getByLabel("End time");
  await end.click({ position: { x: 12, y: 10 } });
  await page.keyboard.type("1230P");
  await expect(end).toHaveValue("12:30");
  await page.keyboard.press("Escape");
  await expect(row.getByRole("button", { name: "When" })).toContainText("9:15");
  await expect(row.getByRole("button", { name: "When" })).toContainText("12:30");
});

test("relates rows of two databases, shown in reverse in the other", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "People");
  await addRow(page, "Anna");
  await newDatabase(page, "Projects");
  await addRow(page, "Garden");
  await addProperty(page, "Owners", "Relation");

  await page.getByRole("button", { name: "Settings of Owners" }).click();
  await page.getByRole("combobox", { name: "Related database" }).click();
  await page.getByRole("option", { name: "People" }).click();
  const reverse = page.getByRole("switch", { name: "Show in People too" });
  await reverse.click({ force: true });
  await expect(reverse).toBeChecked();
  await page.keyboard.press("Escape");

  const garden = page.locator('[data-database-table] tbody tr[data-row="Garden"]');
  await garden.getByRole("button", { name: "Owners" }).click();
  // Checked once the store has it.
  await page.getByRole("checkbox", { name: "Anna" }).click();
  await expect(page.getByRole("checkbox", { name: "Anna" })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(garden.getByRole("link", { name: "Anna" })).toBeVisible();

  await page.getByRole("treeitem").filter({ hasText: "People" }).getByRole("link").click();
  const anna = page.locator('[data-database-table] tbody tr[data-row="Anna"]');
  await expect(anna.getByRole("link", { name: "Garden" })).toBeVisible();
});

test("shows rows in views: filtered and sorted, on a board, in a list and on a calendar", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Garden");
  await addProperty(page, "Status", "Select");
  await addProperty(page, "Due", "Date");
  await addRow(page, "Plant tulips");
  await addRow(page, "Prune roses");
  const table = page.locator("[data-database-table] tbody tr");
  await table.first().getByRole("button", { name: "Status" }).click();
  await page.getByRole("textbox", { name: "Find or create an option" }).fill("Doing");
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Find or create an option" }).press("Escape");

  // A filter, which the view keeps.
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: "Add a filter" }).click();
  await page.getByRole("textbox", { name: "Value" }).fill("roses");
  await expect(table).toHaveCount(1);
  await page.getByRole("button", { name: "Remove the filter" }).click();
  await expect(table).toHaveCount(2);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Sort" }).click();
  await page.getByRole("button", { name: "Add a sort" }).click();
  await page.getByRole("combobox", { name: "Direction" }).click();
  await page.getByRole("option", { name: "Descending" }).click();
  await expect(table.first()).toHaveAttribute("data-row", "Prune roses");
  await page.keyboard.press("Escape");

  // A board: drag a card to another column.
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Board" }).click();
  const doing = page.locator('[data-lane="Doing"]');
  const none = page.locator('[data-lane="No Status"]');
  await expect(doing.locator("[data-card]")).toHaveCount(1);
  await none.locator('[data-card="Prune roses"]').dragTo(doing);
  await expect(doing.locator("[data-card]")).toHaveCount(2);
  await expect(none.locator("[data-card]")).toHaveCount(0);

  // A list, opening a row.
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "List" }).click();
  await expect(page.locator("[data-list-row]")).toHaveCount(2);

  // A calendar: a row made on a day, then moved to another.
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Calendar" }).click();
  const day = page.locator("[data-day]").nth(10);
  const date = await day.getAttribute("data-day");
  await day.getByRole("button", { name: /^New row on/ }).click();
  await expect(day.locator("[data-event]")).toHaveCount(1);
  const later = page.locator("[data-day]").nth(12);
  await day.locator("[data-event]").dragTo(later);
  await expect(later.locator("[data-event]")).toHaveCount(1);
  await expect(day.locator("[data-event]")).toHaveCount(0);
  expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  // A week, left of the ad-hoc filters, remembered on the device.
  const span = page.locator("[data-calendar-span]");
  await span.getByText("Week").click();
  const days = page.locator("[data-day]");
  await expect(days).toHaveCount(7);
  const today = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  await expect(page.locator(`[data-day="${today}"]`)).toBeVisible();

  // An hour grid: a drag over free time makes a row there, whose block moves to another time, and its end to another.
  const column = page.locator(`[data-day="${today}"]`);
  await page.locator("[data-week]").scrollIntoViewIfNeeded();
  const box = (await column.boundingBox())!;
  const x = box.x + box.width / 2;
  const hour = (h: number) => box.y + h * 48;
  const drag = async (from: number, to: number) => {
    await page.mouse.move(x, from);
    await page.mouse.down();
    await page.mouse.move(x, to, { steps: 6 });
    await page.mouse.up();
  };
  await drag(hour(10) + 2, hour(11) + 2);
  const block = column.locator("[data-event]");
  await expect(block).toHaveCount(1);
  await expect(block.locator("[data-event-time]")).toHaveText("10:00 – 11:00");
  await drag(hour(10.5), hour(12.5));
  await expect(block.locator("[data-event-time]")).toHaveText("12:00 – 13:00");
  await drag(hour(13) - 4, hour(14));
  await expect(block.locator("[data-event-time]")).toHaveText("12:00 – 14:00");

  await page.getByRole("button", { name: "Next week" }).click();
  await expect(days).toHaveCount(7);
  await expect(page.locator(`[data-day="${today}"]`)).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-day]")).toHaveCount(7);
  await page.locator("[data-calendar-span]").getByText("Month").click();
  await expect(page.locator("[data-day]")).not.toHaveCount(7);

  // The views stay, and the first still sorts.
  await page.reload();
  await expect(page.locator("[data-views] button[aria-pressed]")).toHaveCount(4);
  await page.getByRole("button", { name: "Table" }).click();
  await expect(table.first()).toHaveAttribute("data-row", "Prune roses");
});

test("puts a database inside a page, edited there, which goes into the trash with its block", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Garden");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/database");
  await page.getByRole("option", { name: /^Database/ }).click();

  const inline = page.locator("[data-inline-view]");
  await expect(inline).toBeVisible();
  await inline.getByRole("textbox", { name: "Database's title" }).fill("Beds");
  await addProperty(page, "Sown", "Checkbox");
  await addRow(page, "Carrots");
  await inline.getByRole("checkbox", { name: "Sown" }).click();
  await expect(inline.getByRole("checkbox", { name: "Sown" })).toBeChecked();
  // Typing in the database stays there, out of the page's text.
  await expect(page.locator(".bn-editor .bn-inline-content").filter({ hasText: "Carrots" })).toHaveCount(0);

  // The database is the page's subpage, and opens as a page of its own with the same rows.
  await page.getByRole("button", { name: "Show subpages" }).click();
  const beds = page.getByRole("tree").getByRole("link", { name: "Beds" });
  await beds.click();
  await expect(page.locator('[data-database-table] tbody tr[data-row="Carrots"]')).toBeVisible();
  await page.goBack();
  await expect(inline).toBeVisible();

  // Removing the block moves the database into the trash; undoing brings it back.
  await page.locator("[data-inline-database]").hover();
  await page.locator(".bn-side-menu [draggable]").first().click();
  // The block menu opens beside the sidebar, which would take a real click.
  await page.getByRole("menuitem", { name: "Delete" }).dispatchEvent("click");
  await expect(inline).toHaveCount(0);
  await expect(beds).toHaveCount(0);
  await page.locator(".bn-editor").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(inline).toBeVisible();
  await expect(beds).toHaveCount(1);
});

test("keeps a row's versions with its properties, and restores them", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Text");
  await addRow(page, "Plant tulips");
  const row = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await row.getByRole("textbox", { name: "Status" }).fill("Doing");
  await row.getByRole("button", { name: "Actions for Plant tulips" }).click();
  await page.getByRole("menuitem", { name: "Open as a page" }).click();
  const status = page.locator("[data-row-properties]").getByRole("textbox", { name: "Status" });
  await expect(status).toHaveValue("Doing");
  await page.waitForTimeout(500);
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitForTimeout(300);

  await status.fill("Done");
  await page.waitForTimeout(500);
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitForTimeout(300);

  await page.getByRole("button", { name: "Page history" }).click();
  const versions = page.getByRole("listbox", { name: "Versions" }).getByRole("option");
  await expect(versions).toHaveCount(2);
  await expect(page.locator("[data-version-cells]")).toContainText("Done");
  await page.getByText("Changes", { exact: true }).click();
  await expect(page.locator("[data-cell-change]")).toHaveText("Status: Doing → Done");

  await versions.nth(1).click();
  await page.getByRole("button", { name: "Restore this version" }).click();
  await expect(status).toHaveValue("Doing");
});

test("moves properties and the rows' names by dragging them: headers, the view's list, a row's page", async ({
  page,
}) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Text");
  await addProperty(page, "Estimate", "Number");
  await addRow(page, "Plant tulips");
  const headers = page.locator("[data-database-table] thead th");
  const header = (name: string) => headers.filter({ hasText: name });
  await expect(headers).toHaveText(["", "Name", "Status", "Estimate", ""]);

  // The names go to the right of a property.
  await header("Name").dragTo(header("Estimate"), { targetPosition: { x: 150, y: 10 } });
  await expect(headers).toHaveText(["", "Status", "Estimate", "Name", ""]);
  await header("Estimate").dragTo(header("Status"), { targetPosition: { x: 10, y: 10 } });
  await expect(headers).toHaveText(["", "Estimate", "Status", "Name", ""]);

  // The view's list of properties shows them in that order, and moves them too.
  await page.getByRole("button", { name: "Properties" }).click();
  const list = page.locator(".mantine-Popover-dropdown");
  await expect(list.locator("[data-property-name]")).toHaveText(["Estimate", "Status", "Name"]);
  await list.getByLabel("Move Name").dragTo(list.getByLabel("Move Estimate"), { targetPosition: { x: 8, y: 1 } });
  await expect(headers).toHaveText(["", "Name", "Estimate", "Status", ""]);
  // A property's name there opens its settings, in place of the list.
  await list.getByRole("button", { name: "Settings of Status" }).click();
  await list.getByRole("textbox", { name: "Name" }).fill("State");
  await expect(headers).toHaveText(["", "Name", "Estimate", "State", ""]);
  await list.getByRole("button", { name: "Back to the properties" }).click();
  await expect(list.locator("[data-property-name]")).toHaveText(["Name", "Estimate", "State"]);
  // A new one too, whose settings open at once.
  await list.getByRole("button", { name: "Add a property" }).click();
  await list.getByRole("textbox", { name: "Name" }).fill("Due");
  await list.getByRole("button", { name: "Back to the properties" }).click();
  await expect(list.locator("[data-property-name]")).toHaveText(["Name", "Estimate", "State", "Due"]);
  await page.keyboard.press("Escape");

  // On a row's page, by their names.
  const row = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await row.getByRole("button", { name: "Actions for Plant tulips" }).click();
  await page.getByRole("menuitem", { name: "Open as a page" }).click();
  const properties = page.locator("[data-row-properties] [data-property-name]");
  await expect(properties).toHaveText(["Estimate", "State", "Due"]);
  await properties
    .filter({ hasText: "Estimate" })
    .dragTo(properties.filter({ hasText: "State" }), { targetPosition: { x: 10, y: 25 } });
  await expect(properties).toHaveText(["State", "Estimate", "Due"]);
  await page.goBack();
  await expect(headers).toHaveText(["", "Name", "State", "Estimate", "Due", ""]);
});

test("moves properties by dragging their values on a board's cards", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Select");
  await addProperty(page, "Estimate", "Number");
  await addProperty(page, "Note", "Text");
  await addRow(page, "Plant tulips");
  const tulips = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await tulips.getByRole("textbox", { name: "Estimate" }).fill("2");
  await tulips.getByRole("textbox", { name: "Note" }).fill("Bulbs");
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Board" }).click();

  const values = page.locator('[data-card="Plant tulips"] [data-value-of]');
  const order = () =>
    values.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-value-of")));
  await expect.poll(order).toEqual(["Estimate", "Note"]);
  await values.nth(1).dragTo(values.nth(0), { targetPosition: { x: 10, y: 2 } });
  await expect.poll(order).toEqual(["Note", "Estimate"]);
  await page.locator("[data-views] [data-view]").filter({ hasText: "Table" }).click();
  await expect(page.locator("[data-database-table] thead th")).toHaveText([
    "",
    "Name",
    "Status",
    "Note",
    "Estimate",
    "",
  ]);
});

test("orders a board's groups by dragging them by their names", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Select");
  await addRow(page, "Plant tulips");
  const tulips = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  for (const name of ["Todo", "Doing", "Done"]) {
    await tulips.getByRole("button", { name: "Status" }).click();
    await page.getByRole("textbox", { name: "Find or create an option" }).fill(name);
    await page.keyboard.press("Enter");
    await expect(tulips.getByText(name)).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Board" }).click();

  const lanes = page.locator("[data-board] [data-lane]");
  const order = () => lanes.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-lane")));
  await expect.poll(order).toEqual(["No Status", "Todo", "Doing", "Done"]);
  await page
    .getByLabel("Move the group Done")
    .dragTo(page.getByLabel("Move the group Todo"), { targetPosition: { x: 2, y: 4 } });
  await expect.poll(order).toEqual(["No Status", "Done", "Todo", "Doing"]);
  // The group without an option stays first.
  await expect(page.getByLabel("Move the group No Status")).toHaveCount(0);
});

test("moves a database's columns by dragging them inside a page", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Garden");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/database");
  await page.getByRole("option", { name: /^Database/ }).click();
  const inline = page.locator("[data-inline-view]");
  await expect(inline).toBeVisible();
  await addProperty(page, "Sown", "Checkbox");

  const headers = inline.locator("[data-database-table] thead th");
  await expect(headers).toHaveText(["", "Name", "Sown", ""]);
  await headers.filter({ hasText: "Sown" }).dragTo(headers.filter({ hasText: "Name" }), {
    targetPosition: { x: 10, y: 10 },
  });
  await expect(headers).toHaveText(["", "Sown", "Name", ""]);
  // Nothing was dropped into the page's text.
  await expect(page.locator(".bn-editor .bn-inline-content").filter({ hasText: /\S/ })).toHaveCount(0);
});

test("orders views by dragging them, and from their menus", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  for (const layout of ["Board", "List"]) {
    await page.getByRole("button", { name: "Add a view" }).click();
    await page.getByRole("menuitem", { name: layout }).click();
  }
  const views = page.locator("[data-views] [data-view]");
  await expect(views).toHaveText(["Table", "Board", "List"]);

  await views
    .filter({ hasText: "List" })
    .dragTo(views.filter({ hasText: "Table" }), { targetPosition: { x: 4, y: 8 } });
  await expect(views).toHaveText(["List", "Table", "Board"]);

  await views.filter({ hasText: "Board" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move left" }).click();
  await expect(views).toHaveText(["List", "Board", "Table"]);
});

test("Mod+F searches a database's rows, on its page and in a page holding it", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addRow(page, "Plant tulips");
  await addRow(page, "Prune roses");
  await page.locator("[data-database-table] thead").click();

  await page.keyboard.press("ControlOrMeta+f");
  const search = page.locator("[data-database-search]");
  await expect(search).toBeFocused();
  await page.keyboard.type("rose");
  await expect(page.locator("[data-database-table] tbody tr")).toHaveCount(1);
  // Again: its text, to type anew.
  await page.locator("[data-database-table] thead").click();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(search).toBeFocused();
  await page.keyboard.type("tulip");
  await expect(page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]')).toBeVisible();
  await expect(page.locator("[data-database-table] tbody tr")).toHaveCount(1);

  // In a page, only with the focus in the database.
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Garden");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/database");
  await page.getByRole("option", { name: /^Database/ }).click();
  const inline = page.locator("[data-inline-view]");
  await addRow(page, "Carrots");
  await inline.locator("thead").click();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(inline.locator("[data-database-search]")).toBeFocused();
});

test("shows a row's empty properties on its page as dashes", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Select");
  await addProperty(page, "Notes", "Text");
  await addProperty(page, "Done", "Checkbox");
  await addRow(page, "Plant tulips");
  const row = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await row.getByRole("button", { name: "Actions for Plant tulips" }).click();
  await page.getByRole("menuitem", { name: "Open as a page" }).click();

  const properties = page.locator("[data-row-properties]");
  await expect(properties.getByRole("button", { name: "Status", exact: true })).toHaveText("—");
  await expect(properties.getByRole("textbox", { name: "Notes" })).toHaveAttribute("placeholder", "—");
  await expect(properties.getByRole("checkbox", { name: "Done" })).not.toBeChecked();

  await properties.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("textbox", { name: "Find or create an option" }).fill("Doing");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(properties.getByRole("button", { name: "Status", exact: true })).toHaveText("Doing");
  await expect(properties.locator("[data-empty]")).toHaveCount(0);
});

test("adds rows from the New at the top: in a table above the others, elsewhere opening the row", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addRow(page, "Plant tulips");
  await page.getByRole("button", { name: "New row" }).click();
  await expect(
    page.locator("[data-database-table] tbody tr").first().getByRole("textbox", { name: "Name" }),
  ).toBeFocused();
  await page.keyboard.type("Water the beds");
  await expect(page.locator("[data-database-table] tbody tr").first()).toHaveAttribute("data-row", "Water the beds");
  await expect(page.locator("[data-database-table] tbody tr")).toHaveCount(2);

  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "List" }).click();
  await expect(page.getByRole("button", { name: "List", exact: true })).toHaveAttribute("aria-pressed", "true");
  const before = page.url();
  await page.getByRole("button", { name: "New row" }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.locator("[data-row-properties]")).toHaveCount(1);
});

test("filters rows ad hoc by each property, for the visit only, with the search in the same row", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Select");
  await addProperty(page, "Done", "Checkbox");
  for (const title of ["Plant tulips", "Prune roses", "Water"]) await addRow(page, title);
  const rows = page.locator("[data-database-table] tbody tr");
  const status = async (title: string, option: string) => {
    await page.locator(`tr[data-row="${title}"]`).getByRole("button", { name: "Status" }).click();
    await page.getByRole("textbox", { name: "Find or create an option" }).fill(option);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
  };
  await status("Plant tulips", "Doing");
  await status("Prune roses", "Done");
  await page.locator('tr[data-row="Prune roses"]').getByRole("checkbox", { name: "Done" }).check();

  const quick = page.locator("[data-quick-filters]");
  await expect(quick.locator("[data-quick-filter]")).toHaveText(["Name", "Status", "Done"]);
  await expect(quick.getByRole("button", { name: "Search rows" })).toBeVisible();

  await quick.locator("[data-quick-filter='Status']").click();
  const dropdown = page.locator(".mantine-Popover-dropdown");
  await dropdown.getByRole("checkbox", { name: "Doing" }).check();
  await dropdown.getByRole("checkbox", { name: "Done" }).check();
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(2);
  await expect(quick.locator("[data-quick-filter='Status']")).toHaveText("Status: Doing, Done");

  await quick.locator("[data-quick-filter='Done']").click();
  await dropdown.getByText("Not checked").click();
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(1);
  await expect(page.locator('tr[data-row="Plant tulips"]')).toBeVisible();

  await quick.getByRole("button", { name: "Remove the filter on Done" }).click();
  await expect(rows).toHaveCount(2);
  await quick.locator("[data-quick-filter='Name']").click();
  await page.getByPlaceholder("contains…").fill("prune");
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(1);

  await quick.getByRole("button", { name: "Reset" }).click();
  await expect(rows).toHaveCount(3);
  // Nothing was saved: the view's own filters are none.
  await expect(page.getByRole("button", { name: "Filter", exact: true })).not.toContainText(/\d/);
});

test("resizes a table's columns by their headers' edges, for the view, and back by a double click", async ({
  page,
}) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Text");
  await addRow(page, "Plant tulips");
  const header = page.locator("[data-database-table] thead th").filter({ hasText: "Status" });
  const width = async () => Math.round((await header.boundingBox())!.width);
  const before = await width();
  expect(before).toBe(180);

  const handle = page.getByRole("separator", { name: "Resize Status" });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(width).toBe(240);
  // Not moved, nor its settings opened.
  await expect(page.locator("[data-database-table] thead th")).toHaveText(["", "Name", "Status", ""]);
  await expect(page.locator(".mantine-Popover-dropdown")).toHaveCount(0);

  // The view keeps it.
  await page.reload();
  await expect.poll(width).toBe(240);
  await page.getByRole("separator", { name: "Resize Status" }).dblclick();
  await expect.poll(width).toBe(180);
});

test("edits values in place on boards, lists and galleries, an unticked checkbox shown too", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await addProperty(page, "Status", "Select");
  await addProperty(page, "Done", "Checkbox");
  await addProperty(page, "Note", "Text");
  await addRow(page, "Plant tulips");
  const tulips = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await tulips.getByRole("textbox", { name: "Note" }).fill("Bulbs");

  // A board's card: the checkbox shows unticked, and ticks there.
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Board" }).click();
  const card = page.locator('[data-card="Plant tulips"]');
  await expect(card.getByRole("checkbox", { name: "Done" })).not.toBeChecked();
  await card.getByRole("checkbox", { name: "Done" }).click();
  await expect(card.getByRole("checkbox", { name: "Done" })).toBeChecked();
  // A text emptied as it's typed stays until the focus leaves.
  const note = card.getByRole("textbox", { name: "Note" });
  await note.fill("");
  await expect(note).toBeFocused();
  await note.fill("Bulbs and bonemeal");
  await note.press("Enter");
  await expect(card.getByRole("textbox", { name: "Note" })).toHaveValue("Bulbs and bonemeal");

  // A list's row.
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "List" }).click();
  const item = page.locator('[data-list-row="Plant tulips"]');
  await item.getByRole("checkbox", { name: "Done" }).click();
  await expect(item.getByRole("checkbox", { name: "Done" })).not.toBeChecked();

  // A gallery's card.
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Gallery" }).click();
  const tile = page.locator('[data-gallery-card="Plant tulips"]');
  await expect(tile.getByRole("checkbox", { name: "Done" })).not.toBeChecked();
  await tile.getByRole("textbox", { name: "Note" }).fill("Bulbs");

  await page.locator("[data-views] [data-view]").filter({ hasText: "Table" }).click();
  await expect(tulips.getByRole("checkbox", { name: "Done" })).not.toBeChecked();
  await expect(tulips.getByRole("textbox", { name: "Note" })).toHaveValue("Bulbs");
});

test("colours a table's rows by conditions, dates counted from today, and filters by them too", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Chores");
  await addProperty(page, "Due", "Date");
  await addProperty(page, "Done", "Checkbox");
  await addRow(page, "Water plants");
  await addRow(page, "Sweep");
  const water = page.locator('[data-database-table] tbody tr[data-row="Water plants"]');
  const sweep = page.locator('[data-database-table] tbody tr[data-row="Sweep"]');
  await water.getByRole("button", { name: "Due" }).click();
  await page.locator(".mantine-DatePicker-day[data-today]:not([data-outside])").click();
  await page.keyboard.press("Escape");

  // Due today: red, the first colour; then done: orange, the next.
  await page.getByRole("button", { name: "Colours" }).click();
  const colours = page.locator("[data-row-colors]");
  await colours.getByRole("button", { name: "Add a colour" }).click();
  await colours.getByRole("combobox", { name: "Property to filter by" }).click();
  await page.getByRole("option", { name: "Due", exact: true }).click();
  await colours.getByRole("combobox", { name: "Which date" }).click();
  await page.getByRole("option", { name: "Today", exact: true }).click();
  await expect(water).toHaveAttribute("data-row-color", "red");
  await expect(sweep).not.toHaveAttribute("data-row-color");

  await colours.getByRole("button", { name: "Add a colour" }).click();
  await expect(colours.getByRole("combobox", { name: "Property to filter by" })).toHaveCount(2);
  await colours.getByRole("combobox", { name: "Property to filter by" }).last().click();
  await page.getByRole("option", { name: "Done", exact: true }).click();
  await page.keyboard.press("Escape");
  await sweep.getByRole("checkbox", { name: "Done" }).check();
  await expect(sweep).toHaveAttribute("data-row-color", "orange");
  await expect(water).toHaveAttribute("data-row-color", "red");

  // The view keeps them, after a reload too.
  await page.reload();
  await expect(water).toHaveAttribute("data-row-color", "red");
  await expect(page.getByRole("button", { name: "Colours" })).toContainText("2");

  // A filter counts from today too.
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: "Add a filter" }).click();
  const filters = page.locator("[data-filters]");
  await filters.getByRole("combobox", { name: "Property to filter by" }).click();
  await page.getByRole("option", { name: "Due", exact: true }).click();
  await filters.getByRole("combobox", { name: "Which date" }).click();
  await page.getByRole("option", { name: "The next days", exact: true }).click();
  await expect(filters.getByRole("textbox", { name: "Number of days" })).toHaveValue("7");
  await expect(page.locator("[data-database-table] tbody tr")).toHaveCount(1);
  await filters.getByRole("combobox", { name: "Which date" }).click();
  await page.getByRole("option", { name: "Tomorrow", exact: true }).click();
  await expect(page.locator("[data-database-table] tbody tr")).toHaveCount(0);
});

test("moves a card to another column of a board from its menu, where dragging doesn't work", async ({ page }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Garden");
  await addProperty(page, "Status", "Select");
  await addRow(page, "Plant tulips");
  const table = page.locator("[data-database-table] tbody tr");
  await table.first().getByRole("button", { name: "Status" }).click();
  await page.getByRole("textbox", { name: "Find or create an option" }).fill("Doing");
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Find or create an option" }).press("Escape");

  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("menuitem", { name: "Board" }).click();
  const doing = page.locator('[data-lane="Doing"]');
  const none = page.locator('[data-lane="No Status"]');
  await expect(doing.locator("[data-card]")).toHaveCount(1);
  await doing.locator('[data-card="Plant tulips"]').click({ button: "right", position: { x: 4, y: 4 } });
  const menu = page.locator("[data-context-menu]");
  await expect(menu.getByRole("menuitem", { name: "Doing" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "No Status" }).click();
  await expect(none.locator("[data-card]")).toHaveCount(1);
  await expect(doing.locator("[data-card]")).toHaveCount(0);
});

test("on a phone, a table's rows are cards, a board shows a column at a time, a month is an agenda", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  await newDatabase(page, "Garden");
  await addProperty(page, "Status", "Select");
  await addProperty(page, "Due", "Date");
  await addRow(page, "Plant tulips");
  await addRow(page, "Prune roses");
  const tulips = page.locator('[data-database-table] tbody tr[data-row="Plant tulips"]');
  await tulips.getByRole("button", { name: "Status" }).click();
  await page.getByRole("textbox", { name: "Find or create an option" }).fill("Doing");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const context = await browser.newContext({
    viewport: { width: 390, height: 760 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
  });
  const phone = await context.newPage();
  await logIn(phone);
  await phone.getByRole("button", { name: "Show or hide the sidebar" }).click();
  await phone.locator("[data-page][data-depth]").getByRole("link", { name: "Garden" }).click();

  // Cards, each with its title and its first properties.
  const cards = phone.locator("[data-cards] [data-card]");
  await expect(cards).toHaveCount(2);
  await expect(phone.locator("[data-database-table]")).toHaveCount(0);
  await expect(cards.filter({ hasText: "Plant tulips" })).toContainText("Status");
  await expect(cards.filter({ hasText: "Plant tulips" })).toContainText("Doing");

  // Filters in a drawer from the foot of the screen.
  await phone.getByRole("button", { name: "Filter" }).click();
  const sheet = phone.getByRole("dialog", { name: "Filter" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Add a filter" }).click();
  await sheet.getByRole("textbox", { name: "Value" }).fill("roses");
  await expect(cards).toHaveCount(1);
  await sheet.getByRole("button", { name: "Remove the filter" }).click();
  await phone.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // The view's setting: the table on phones too, which the other device sees as well.
  await phone.locator("[data-phone-layout]").click();
  await phone.getByRole("menuitem", { name: "Table" }).click();
  await expect(phone.locator("[data-database-table]")).toBeVisible();
  await phone.locator("[data-phone-layout]").click();
  await phone.getByRole("menuitem", { name: "Cards" }).click();
  await expect(cards).toHaveCount(2);

  // A board: one column, the first with cards, then the next by the control or a swipe.
  await phone.getByRole("button", { name: "Add a view" }).click();
  await phone.getByRole("menuitem", { name: "Board" }).click();
  const lanes = phone.locator("[data-lane]");
  await expect(lanes).toHaveCount(1);
  await expect(lanes).toHaveAttribute("data-lane", "No Status");
  await expect(phone.getByRole("menu")).toBeHidden();
  const cdp = await context.newCDPSession(phone);
  const box = (await lanes.boundingBox())!;
  const y = box.y + 20;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 300, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 120, y: y + 5 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(lanes).toHaveAttribute("data-lane", "Doing");
  await phone
    .locator("[data-board-lanes]")
    .getByText(/^No Status/)
    .click();
  await expect(lanes).toHaveAttribute("data-lane", "No Status");

  // A month: an agenda of the days with rows.
  await phone.getByRole("button", { name: "Add a view" }).click();
  await phone.getByRole("menuitem", { name: "Calendar" }).click();
  const agenda = phone.locator("[data-agenda]");
  await expect(agenda).toContainText("No rows this month");
  await agenda.getByRole("button", { name: "New", exact: true }).click();
  await expect(agenda.locator("[data-event]")).toHaveCount(1);
  await expect(agenda.locator("[data-day]")).toHaveCount(1);
  await context.close();
});
