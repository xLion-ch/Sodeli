import { expect, test } from "@playwright/test";
import { ADMIN, logOut, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("the admin invites someone, whose link makes one account", async ({ page, browser }) => {
  await setUpAdmin(page);
  await page.goto("/settings");
  await page.getByLabel("For whom (optional)").fill("Grace");
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByRole("textbox", { name: "" }).and(page.locator("input[readonly]")).inputValue();
  expect(link).toMatch(/\/join\/[\w-]{43}$/);
  await expect(page.getByText("Grace", { exact: true })).toBeVisible();

  const guest = await browser.newPage();
  await guest.goto(link);
  await expect(guest.getByText(`${ADMIN.name} invited you.`)).toBeVisible();
  await guest.getByLabel("Name").fill("Grace");
  await guest.getByLabel("Email address").fill(ADMIN.email);
  await guest.getByLabel("Password", { exact: true }).fill("another long password");
  await guest.getByRole("button", { name: "Create account" }).click();
  await expect(guest.getByText("There's an account with this email address already.")).toBeVisible();
  await guest.getByLabel("Email address").fill("grace@example.com");
  await guest.getByRole("button", { name: "Create account" }).click();
  await expect(guest.getByText("Welcome, Grace")).toBeVisible();

  // Grace isn't the admin.
  await guest.goto("/settings");
  await expect(guest.getByRole("heading", { name: "Devices" })).toBeVisible();
  await expect(guest.getByRole("heading", { name: "Invitations" })).toHaveCount(0);

  // The link is used up.
  await logOut(guest, "Grace");
  await guest.goto(link);
  await expect(guest.getByText("This invitation link has been used, withdrawn or has expired.")).toBeVisible();
});

test("a withdrawn invitation leads nowhere", async ({ page, browser }) => {
  await setUpAdmin(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.locator("input[readonly]").inputValue();

  await page.getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByRole("button", { name: "Withdraw" })).toHaveCount(0);

  const guest = await browser.newPage();
  await guest.goto(link);
  await expect(guest.getByText("This invitation link has been used, withdrawn or has expired.")).toBeVisible();
});
