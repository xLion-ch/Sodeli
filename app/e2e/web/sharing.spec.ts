import { expect, type Page, test } from "@playwright/test";
import { invite, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function switchTo(page: Page, space: string): Promise<void> {
  await page.getByRole("button", { name: "Switch space" }).click();
  await page.getByRole("menuitem", { name: space }).click();
  await expect(page.getByRole("button", { name: "Switch space" })).toContainText(space);
}

test("an owner shares a space, whose readers only read and whose editors edit", async ({ page, browser }) => {
  await setUpAdmin(page);
  const grace = await invite(page, browser, "Grace", "grace@example.com");

  // Ada makes a space with a page, and adds Grace to it as a reader.
  await page.goto("/");
  await page.getByRole("button", { name: "Switch space" }).click();
  await page.getByRole("menuitem", { name: "New space…" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Family");
  await page.getByRole("button", { name: "Create space" }).click();
  await page.getByRole("button", { name: "New page" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Groceries");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.getByRole("button", { name: "Switch space" }).click();
  await page.getByRole("menuitem", { name: "Members…" }).click();
  await expect(page.locator("[data-member='ada@example.com']").getByRole("combobox", { name: "Role" })).toHaveValue(
    "Owner",
  );
  await page.getByRole("combobox", { name: "Add someone" }).click();
  await page.getByRole("option", { name: "Grace (grace@example.com)" }).click();
  await page.getByRole("combobox", { name: "Role" }).last().click();
  await page.getByRole("option", { name: "Reader" }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator("[data-member='grace@example.com']")).toBeVisible();
  await expect(page.getByText("Everyone on this server is a member already.")).toBeVisible();

  // Grace gets it with her next sync, read-only.
  await grace.reload();
  await switchTo(grace, "Family");
  await expect(grace.getByText("Read only")).toBeVisible();
  await expect(grace.getByRole("button", { name: "New page" })).toBeHidden();
  await grace.getByRole("navigation").getByRole("link", { name: "Groceries" }).click();
  await expect(grace.getByRole("textbox", { name: "Title" })).toHaveAttribute("readonly");

  // Every member sees the members, and only owners change them.
  await grace.getByRole("button", { name: "Switch space" }).click();
  await grace.getByRole("menuitem", { name: "Members…" }).click();
  await expect(grace.locator("[data-member='ada@example.com']")).toContainText("Owner");
  await expect(grace.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await grace.keyboard.press("Escape");

  // As an editor, Grace edits, and Ada gets it.
  await page.locator("[data-member='grace@example.com']").getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: "Editor" }).click();
  await expect(page.locator("[data-member='grace@example.com']").getByRole("combobox", { name: "Role" })).toHaveValue(
    "Editor",
  );
  await grace.reload();
  await expect(grace.getByText("Read only")).toBeHidden();
  await grace.getByRole("textbox", { name: "Title" }).fill("Groceries for Sunday");
  await expect(grace.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Groceries for Sunday" })).toBeVisible();
});

/** Makes a space named `name` on Ada's page, and adds Grace to it with `role`. */
async function shareSpace(page: Page, name: string, role: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Switch space" }).click();
  await page.getByRole("menuitem", { name: "New space…" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Create space" }).click();
  await page.getByRole("button", { name: "New page" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Plans");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await page.getByRole("button", { name: "Switch space" }).click();
  await page.getByRole("menuitem", { name: "Members…" }).click();
  await page.getByRole("combobox", { name: "Add someone" }).click();
  await page.getByRole("option", { name: "Grace (grace@example.com)" }).click();
  await page.getByRole("combobox", { name: "Role" }).last().click();
  await page.getByRole("option", { name: role }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator("[data-member='grace@example.com']")).toBeVisible();
}

test("a member taken out loses the space, and one who leaves too", async ({ page, browser }) => {
  await setUpAdmin(page);
  const grace = await invite(page, browser, "Grace", "grace@example.com");
  await shareSpace(page, "Family", "Editor");

  await grace.reload();
  await switchTo(grace, "Family");
  await expect(grace.getByRole("navigation").getByRole("link", { name: "Plans" })).toBeVisible();

  // Ada takes Grace out: her device forgets the space with its next sync.
  await page.getByRole("button", { name: "Remove Grace" }).click();
  await expect(page.locator("[data-member='grace@example.com']")).toHaveCount(0);
  await grace.reload();
  await expect(grace.getByRole("button", { name: "Switch space" })).toContainText("Personal");
  await grace.getByRole("button", { name: "Switch space" }).click();
  await expect(grace.getByRole("menuitem", { name: "Family" })).toHaveCount(0);
  await grace.keyboard.press("Escape");

  // Added again, Grace leaves herself, after syncing a change she made offline.
  await page.getByRole("combobox", { name: "Add someone" }).click();
  await page.getByRole("option", { name: "Grace (grace@example.com)" }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await grace.reload();
  await switchTo(grace, "Family");
  await grace.getByRole("navigation").getByRole("link", { name: "Plans" }).click();
  await grace.context().setOffline(true);
  await grace.getByRole("textbox", { name: "Title" }).fill("Plans for the summer");
  await grace.getByRole("button", { name: "Switch space" }).click();
  await grace.getByRole("menuitem", { name: "Leave space…" }).click();
  await expect(
    grace.getByText("1 change in this space hasn't reached the server yet.", { exact: false }),
  ).toBeVisible();
  await grace.getByRole("button", { name: "Sync and leave" }).click();
  await expect(grace.getByText("The changes couldn't be synced", { exact: false })).toBeVisible();
  // Back online, the change syncs by itself, and leaving loses nothing.
  await grace.context().setOffline(false);
  await expect(grace.getByText("hasn't reached the server yet", { exact: false })).toBeHidden();
  await grace.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(grace.getByRole("button", { name: "Switch space" })).toContainText("Personal");
  await expect(grace).toHaveURL(/\/$/);

  await page.reload();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Plans for the summer" })).toBeVisible();
  await page.getByRole("button", { name: "Switch space" }).click();
  await page.getByRole("menuitem", { name: "Members…" }).click();
  await expect(page.locator("[data-member='grace@example.com']")).toHaveCount(0);

  // The last owner can't leave.
  await page.reload();
  await page.getByRole("button", { name: "Switch space" }).click();
  await page.getByRole("menuitem", { name: "Leave space…" }).click();
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(page.getByText("You're the space's only owner.", { exact: false })).toBeVisible();
});
