import { expect, type Page, test } from "@playwright/test";
import { ADMIN, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

const UID = "5C0FFEE0-0000-4000-8000-000000000001";

async function newDatabase(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New database" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

test("shows a database's rows to CalDAV clients, which change and add them", async ({ page, request }) => {
  await setUpAdmin(page);
  await newDatabase(page, "Tasks");
  await page.getByRole("button", { name: "Add a property" }).click();
  const dropdown = page.locator(".mantine-Popover-dropdown");
  await dropdown.getByRole("textbox", { name: "Name" }).fill("Due");
  await dropdown.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Date", exact: true }).click();
  await dropdown.getByRole("textbox", { name: "Name" }).press("Escape");
  const tasks = page.url();

  // A calendar of the database, its events titled by the rows' names.
  await page.getByRole("button", { name: "Calendars" }).click();
  await page.getByRole("button", { name: "New calendar" }).click();
  const calendar = page.locator("[data-calendar]");
  await expect(calendar).toHaveAttribute("data-calendar", "Tasks");
  const address = await page.getByRole("textbox", { name: "Address" }).inputValue();
  expect(address).toMatch(/\/caldav\/calendars\/[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}\/$/);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // A calendar password, shown once.
  await page.goto("/settings?tab=security");
  await page.getByRole("button", { name: "Make a calendar password" }).click();
  await page.getByRole("textbox", { name: "Device" }).fill("Laptop");
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Continue" }).click();
  const password = await page.locator("[data-calendar-password]").inputValue();
  expect(password).toMatch(/^[a-z]{4}(-[a-z]{4}){4}$/);
  await expect(page.locator("[data-calendar-passwords]")).toContainText("Laptop");
  const headers = { Authorization: `Basic ${Buffer.from(`${ADMIN.email}:${password}`).toString("base64")}` };

  // A client finds the calendar, and adds an event to it.
  const home = await request.fetch("/caldav/calendars/", {
    method: "PROPFIND",
    headers: { ...headers, Depth: "1", "Content-Type": "text/xml" },
    data: '<propfind xmlns="DAV:"><prop><displayname/></prop></propfind>',
  });
  expect(home.status()).toBe(207);
  expect(await home.text()).toContain("<d:displayname>Tasks</d:displayname>");
  const path = new URL(address).pathname;
  const made = await request.fetch(`${path}${UID}.ics`, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "text/calendar", "If-None-Match": "*" },
    data: [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Example//CalDAV client 1.0//EN",
      "BEGIN:VEVENT",
      `UID:${UID}`,
      "DTSTAMP:20261201T080000Z",
      "SUMMARY:Dentist",
      "DTSTART;VALUE=DATE:20261210",
      "DESCRIPTION:Bring the X-rays",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n"),
  });
  expect(made.status()).toBe(201);

  // The app gets it as a row, with its page.
  await page.goto(tasks);
  const row = page.locator('[data-database-table] tbody tr[data-row="Dentist"]');
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Due" })).toHaveText("Dec 10, 2026");
  await row.getByRole("button", { name: "Rename Dentist" }).click();
  await row.getByRole("textbox", { name: "Name" }).fill("Dentist at ten");
  await row.getByRole("textbox", { name: "Name" }).press("Enter");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // And the client gets the change, once the app pushed it: "Synced" may still show from before it.
  await expect
    .poll(async () => (await request.get(`${path}${UID}.ics`, { headers })).text())
    .toContain("SUMMARY:Dentist at ten\r\n");
  const event = await request.get(`${path}${UID}.ics`, { headers });
  expect(event.status()).toBe(200);
  expect(await event.text()).toContain("DESCRIPTION:Bring the X-rays\r\n");
});
