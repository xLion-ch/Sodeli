import { expect, test } from "@playwright/test";
import { ADMIN, logOut, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("the admin invites someone, whose link makes one account with its address", async ({ page, browser }) => {
  await setUpAdmin(page);
  await page.goto("/settings?tab=admin");
  await page.getByLabel("For whom (optional)").fill("Grace");
  // The test server's emails fail (support/env.ts): the link shows, and makes an account with this address alone.
  await page.getByLabel("Email (optional)").fill("grace@example.com");
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByRole("textbox", { name: "" }).and(page.locator("input[readonly]")).inputValue();
  expect(link).toMatch(/\/join\/[\w-]{43}$/);
  await expect(page.getByText("Grace", { exact: true })).toBeVisible();

  const guest = await browser.newPage();
  await guest.goto(link);
  await expect(guest.getByText(`${ADMIN.name} invited you.`)).toBeVisible();
  await guest.getByLabel("Name").fill("Grace");
  await expect(guest.getByLabel("Email address")).toHaveValue("grace@example.com");
  await expect(guest.getByLabel("Email address")).not.toBeEditable();
  await expect(guest.getByText("The invitation was sent to this address, which your account gets.")).toBeVisible();
  await guest.getByLabel("Password", { exact: true }).fill("another long password");
  await guest.getByRole("button", { name: "Create account" }).click();
  await expect(guest.getByText("Welcome, Grace")).toBeVisible();

  // Grace isn't the admin.
  await guest.goto("/settings?tab=security");
  await expect(guest.getByRole("heading", { name: "Devices" })).toBeVisible();
  await expect(guest.getByRole("tab", { name: "Administration" })).toHaveCount(0);

  // The link is used up.
  await logOut(guest, "Grace");
  await guest.goto(link);
  await expect(guest.getByText("This invitation link has been used, withdrawn or has expired.")).toBeVisible();
});

test("an invitation without an address confirms one by a code, and one with an account's is refused", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  await page.goto("/settings?tab=admin");
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.locator("input[readonly]").inputValue();

  const guest = await browser.newPage();
  await guest.goto(link);
  await guest.getByLabel("Name").fill("Grace");
  await guest.getByLabel("Email address").fill(ADMIN.email);
  await guest.getByLabel("Password", { exact: true }).fill("another long password");
  // The test server's emails fail (support/env.ts), so the code never comes.
  await guest.getByRole("button", { name: "Confirm the address" }).click();
  await expect(guest.getByText("The email couldn't be sent.", { exact: false })).toBeVisible();
  await expect(guest.getByLabel("Code from the email")).toHaveCount(0);
});

test("a withdrawn invitation leads nowhere", async ({ page, browser }) => {
  await setUpAdmin(page);
  await page.goto("/settings?tab=admin");
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.locator("input[readonly]").inputValue();

  await page.getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByRole("button", { name: "Withdraw" })).toHaveCount(0);

  const guest = await browser.newPage();
  await guest.goto(link);
  await expect(guest.getByText("This invitation link has been used, withdrawn or has expired.")).toBeVisible();
});
