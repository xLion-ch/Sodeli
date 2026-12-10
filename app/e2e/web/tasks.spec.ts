import { expect, type Page, test } from "@playwright/test";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** Chooses one of the tasks page's filters' choices. */
async function choose(page: Page, filter: string, choice: string): Promise<void> {
  await page.locator(`[data-task-filter="${filter}"]`).click();
  await page.getByRole("menuitem", { name: choice, exact: true }).click();
}

async function newPage(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

test("gives tasks due dates, lists them on the tasks page, and checks them there", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Groceries");
  await page.keyboard.press("Enter");

  // "!" in a task offers dates; an exclamation elsewhere stays one.
  await page.keyboard.type("Hello!");
  await expect(page.getByRole("option", { name: "Tomorrow" })).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("[] Buy milk !");
  await page.getByRole("option", { name: "Tomorrow" }).click();
  await expect(page.locator(".bn-editor [data-due]")).toHaveText("Tomorrow");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Call Bob !tod");
  await page.getByRole("option", { name: "Today" }).click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("No date");
  await expect(page.locator(".bn-editor [data-due]")).toHaveText(["Tomorrow", "Today"]);
  await expect(page.locator(".bn-editor [data-due]").nth(1)).toHaveAttribute("data-due-state", "today");

  // The slash menu's "Due date" makes a paragraph a task with one.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("Plain line ");
  await page.keyboard.type("/due date");
  await page.getByRole("option", { name: "Due date" }).click();
  await expect(page.getByRole("option", { name: "Due date" })).toHaveCount(0);
  await page.keyboard.type("24.12.");
  await page.getByRole("option", { name: /24/ }).click();
  await expect(page.locator(".bn-editor [data-content-type=checkListItem]")).toHaveCount(4);

  // A click on a date changes it: a time, then no date at all.
  await page.locator(".bn-editor [data-due]").first().click();
  await page.getByRole("switch", { name: "Include time" }).check();
  await expect(page.locator(".bn-editor [data-due]").first()).toHaveText("Tomorrow, 09:00");
  await page.locator("[data-due-picker]").getByRole("button", { name: "Remove the date" }).click();
  await expect(page.locator(".bn-editor [data-due]")).toHaveCount(2);

  // The tasks page: open ones, the soonest first, those without a date last.
  await page.getByRole("link", { name: "Tasks" }).click();
  const rows = page.locator("[data-tasks] [data-task]");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("Call Bob");
  await expect(rows.first()).toContainText("Groceries");
  await page.getByRole("textbox", { name: "Filter" }).fill("bob");
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Filter" })).toHaveValue("");
  // The sidebar counts the open tasks due today or earlier.
  await expect(page.locator("[data-due-count]")).toHaveText("1");
  await page.getByRole("checkbox", { name: "Call Bob" }).click();
  await expect(rows).toHaveCount(3);
  await expect(page.locator("[data-due-count]")).toHaveCount(0);
  await choose(page, "Status", "Done");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Call Bob");
  await choose(page, "Due", "No date");
  await expect(rows).toHaveCount(0);
  await choose(page, "Due", "With a date");
  await expect(rows).toHaveCount(1);
  // As a database view's filters: a cross takes one back, Reset all of them.
  await page.getByRole("button", { name: "Remove the filter on Due" }).click();
  await expect(page.getByRole("button", { name: "Due: Any time" })).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByRole("button", { name: "Status: Open" })).toBeVisible();
  await expect(rows).toHaveCount(3);
  await choose(page, "Status", "Done");
  await choose(page, "Due", "With a date");

  // Checked here, checked in its page.
  await page.locator("[data-page][data-depth]").getByRole("link", { name: "Groceries" }).click();
  await expect(page.locator(".bn-editor [data-content-type=checkListItem][data-checked=true]")).toContainText(
    "Call Bob",
  );
});

test("changes a task's date on the tasks page by a click on it", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Groceries");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Buy milk !");
  await page.getByRole("option", { name: "Tomorrow" }).click();
  await expect(page.locator(".bn-editor [data-due]")).toHaveText("Tomorrow");

  await page.getByRole("link", { name: "Tasks" }).click();
  const row = page.locator("[data-tasks] [data-task]");
  await row.getByRole("button", { name: "Change the date: Tomorrow" }).click();
  await page.getByRole("switch", { name: "Include time" }).check();
  await expect(row.locator("[data-due-state]")).toHaveText("Tomorrow, 09:00");
  await page.getByRole("button", { name: "Remove the date" }).click();
  await expect(row.locator("[data-due-state]")).toHaveCount(0);
  await expect(row).toContainText("Buy milk");

  // And so in its page.
  await row.getByRole("link", { name: "Groceries" }).click();
  await expect(page.locator(".bn-editor [data-content-type=checkListItem]")).toContainText("Buy milk");
  await expect(page.locator(".bn-editor [data-due]")).toHaveCount(0);
});

test('takes a time typed after "!", with a date or without', async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Calls");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Call Bob !14:00");
  await page.keyboard.press("Enter");
  const dues = page.locator(".bn-editor [data-due]");
  await expect(dues).toHaveText(["Today, 14:00"]);

  await page.keyboard.press("Enter");
  await page.keyboard.type("Call Ann !29.1. 9:30");
  await expect(page.getByRole("option").first()).toHaveText(/29.*09:30/);
  await page.keyboard.press("Enter");
  await expect(dues.nth(1)).toHaveText(/29.*09:30/);

  await page.keyboard.press("Enter");
  await page.keyboard.type("Call Eve !tomorrow 8:15");
  await page.getByRole("option", { name: /Tomorrow, 08:15/ }).click();
  await expect(dues.nth(2)).toHaveText("Tomorrow, 08:15");
});

test('opens the date picker from "!" for another date', async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Trips");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Book train !");
  await page.getByRole("option", { name: "Other date…" }).click();
  const dues = page.locator(".bn-editor [data-due]");
  await expect(dues).toHaveText(["Today"]);
  const picker = page.locator("[data-due-picker]");
  await expect(picker).toBeVisible();
  await picker.getByLabel("Include time").check();
  await expect(dues).toHaveText(["Today, 09:00"]);
});

test("tells where reminders come from when the server sends none", async ({ page }) => {
  await setUpAdmin(page);
  await page.goto("/settings");
  await expect(page.getByText("This server sends no reminders yet")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Remind me on this device" })).toBeDisabled();
});

test("hides completed tasks in pages while the account's preferences say so, on its other devices too", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  await newPage(page, "Chores");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Wash up");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Sweep");
  const tasks = page.locator(".bn-editor [data-content-type=checkListItem]");
  await tasks.first().getByRole("checkbox").click();
  await expect(page.locator(".bn-editor [data-checked=true]")).toHaveCount(1);
  await expect(tasks.filter({ visible: true })).toHaveCount(2);
  const chores = page.url();
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.goto("/settings");
  const hide = page.getByRole("switch", { name: "Hide completed tasks in pages" });
  await hide.click();
  await expect(hide).toBeChecked();
  await page.goto(chores);
  await expect(tasks.filter({ visible: true })).toHaveText(["Sweep"]);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.goto(chores);
  await expect(other.locator(".bn-editor [data-content-type=checkListItem]").filter({ visible: true })).toHaveText([
    "Sweep",
  ]);

  await page.goto("/settings");
  await hide.click();
  await expect(hide).not.toBeChecked();
  await page.goto(chores);
  await expect(tasks.filter({ visible: true })).toHaveCount(2);

  // The same from the sidebar's foot, and by Mod+Shift+X.
  const button = page.locator("[data-sidebar-footer]").getByRole("button", { name: "Hide completed tasks in pages" });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(tasks.filter({ visible: true })).toHaveText(["Sweep"]);
  await page.locator(".bn-editor").click();
  await page.keyboard.press("ControlOrMeta+Shift+X");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(tasks.filter({ visible: true })).toHaveCount(2);
});

test("tells about the server, the spaces, the shortcuts and the licences from the sidebar's foot", async ({ page }) => {
  await setUpAdmin(page);
  await page.locator("[data-sidebar-footer]").getByRole("button", { name: "About Sodeli" }).click();
  const dialog = page.getByRole("dialog", { name: "About Sodeli" });
  await expect(dialog.locator("[data-info=server]")).toContainText("localhost:8181");
  await expect(dialog.locator("[data-info=server]")).toContainText("1 MB");
  await dialog.getByRole("tab", { name: "Spaces" }).click();
  await expect(dialog.locator("[data-info=spaces]")).toContainText("Personal");
  await expect(dialog.locator("[data-info=spaces]")).toContainText("Owner");
  await dialog.getByRole("tab", { name: "Keyboard shortcuts" }).click();
  await expect(dialog.locator("[data-shortcuts]")).toContainText("Show or hide completed tasks");
  await dialog.getByRole("tab", { name: "Licences" }).click();
  const licenses = dialog.locator("[data-info=licenses]");
  await expect(licenses).toContainText("Sodeli is licensed under the Apache License 2.0.");
  await expect(licenses.getByRole("link", { name: "BlockNote" })).toHaveAttribute(
    "href",
    "https://github.com/TypeCellOS/BlockNote",
  );
  await expect(licenses).toContainText("BlockNote by TypeCell (MPL-2.0)");
  await expect(licenses).toContainText("pdfmake includes");
});

test("lists a database's rows with a date as tasks where the date says so, done by a checkbox", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New database" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Meetings");
  for (const [name, type] of [
    ["When", "Date"],
    ["Held", "Checkbox"],
  ]) {
    await page.getByRole("button", { name: "Add a property" }).click();
    const dropdown = page.locator(".mantine-Popover-dropdown");
    await dropdown.getByRole("textbox", { name: "Name" }).fill(name!);
    await dropdown.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: type, exact: true }).click();
    await expect(page.getByRole("listbox")).toBeHidden();
    await dropdown.getByRole("textbox", { name: "Name" }).press("Escape");
    await expect(dropdown).toHaveCount(0);
  }
  const rows = page.locator("[data-database-table] tbody tr");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await rows.first().getByRole("textbox", { name: "Name" }).fill("Planning");
  const planning = page.locator('[data-database-table] tbody tr[data-row="Planning"]');
  await planning.getByRole("button", { name: "When" }).click();
  await page.locator(".mantine-DatePicker-day[data-today]").click();
  await page.keyboard.press("Escape");

  // The date's settings: its rows are tasks, done once "Held" is ticked, reminding at their start.
  await page.getByRole("button", { name: "Settings of When" }).click();
  const tasks = page.getByRole("switch", { name: "Rows are tasks" });
  await tasks.click({ force: true });
  await expect(tasks).toBeChecked();
  await page.getByRole("combobox", { name: "Done when ticked" }).click();
  await page.getByRole("option", { name: "Held" }).click();
  const remind = page.getByRole("switch", { name: "Remind at the start" });
  await remind.click({ force: true });
  await expect(remind).toBeChecked();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Tasks" }).click();
  const listed = page.locator("[data-tasks] [data-task]");
  await expect(listed).toHaveCount(1);
  await expect(listed.first()).toContainText("Planning");
  await expect(listed.first()).toContainText("Meetings");
  await expect(listed.first().locator("[data-due-state]")).toHaveAttribute("data-due-state", "today");
  await page.getByRole("checkbox", { name: "Planning" }).click();
  await expect(listed).toHaveCount(0);

  // Ticked in the database too; the row opens from its task.
  await choose(page, "Status", "Done");
  await listed.first().getByRole("link", { name: "Planning" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Planning");
  await expect(page.locator("[data-row-properties]").getByRole("checkbox", { name: "Held" })).toBeChecked();
});

test("keeps the tasks page's choices for the next visit, but not its words", async ({ page }) => {
  await setUpAdmin(page);
  await page.getByRole("link", { name: "Tasks" }).click();
  await choose(page, "Status", "Done");
  await choose(page, "Due", "No date");
  await choose(page, "Sort by", "Text");
  await page.getByRole("textbox", { name: "Filter" }).fill("milk");

  await page.reload();
  await expect(page.getByRole("button", { name: "Status: Done" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Due: No date" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sort by: Text" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Filter" })).toHaveValue("");
});
