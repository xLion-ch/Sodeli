import { expect, test } from "@playwright/test";
import { ADMIN, invite, logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("the admin's reset link sets a new password, once, and logs out the account's devices", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  const grace = await invite(page, browser, "Grace", "grace@example.com");

  await page.goto("/settings?tab=admin");
  await page.locator("[data-user='grace@example.com']").getByRole("button", { name: "Reset link" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
  await dialog.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  const link = await page.locator("[data-reset-link]").inputValue();
  expect(link).toMatch(/\/reset\/[\w-]{43}$/);
  // The admin's own account changes its password in the settings instead.
  await expect(page.locator(`[data-user='${ADMIN.email}']`).getByRole("button")).toHaveCount(0);

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(link);
  await expect(stranger.getByText("Set a new password for Grace (grace@example.com).")).toBeVisible();
  await stranger.getByLabel("New password").fill("a brand new password");
  await stranger.getByRole("button", { name: "Set the new password" }).click();
  await expect(stranger.locator("[data-reset-done]")).toBeVisible();

  // Grace's device is logged out; the new password logs in; the link works no more.
  await grace.reload();
  await expect(grace).toHaveURL(/\/login$/);
  await logIn(grace, "grace@example.com", "a brand new password");
  await expect(grace.getByText("Welcome, Grace")).toBeVisible();
  await stranger.goto(link);
  await expect(stranger.getByText("This link was used, replaced, or has expired.")).toBeVisible();
});

test("a forgotten password asks the server for a code by email", async ({ page }) => {
  await setUpAdmin(page);
  await page.getByRole("button", { name: new RegExp(ADMIN.name) }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.getByRole("dialog", { name: "Log out?" }).getByRole("button", { name: "Log out" }).click();

  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "A new password" })).toBeVisible();
  await page.getByLabel("Email address").fill(ADMIN.email);
  await page.getByRole("button", { name: "Send the code" }).click();
  // The test server's emails never leave (support/env.ts): the code itself is the server's tests'.
  await expect(page.getByText(`If ${ADMIN.email} has an account here`)).toBeVisible();
  await page.getByLabel("Code from the email").fill("aaaaa-aaaaa");
  await page.getByLabel("New password").fill("a brand new password");
  await page.getByRole("button", { name: "Set the new password" }).click();
  await expect(page.getByText("This code isn't right, or it expired.")).toBeVisible();

  await page.getByRole("link", { name: "Back to the login" }).click();
  await logIn(page);
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
});

test("the admin removes an account, which logs it out", async ({ page, browser }) => {
  await setUpAdmin(page);
  const grace = await invite(page, browser, "Grace", "grace@example.com");

  await page.goto("/settings?tab=admin");
  await page.locator("[data-user='grace@example.com']").getByRole("button", { name: "Remove…" }).click();
  await expect(page.getByText("Grace can't log in any more")).toBeVisible();
  await page.getByRole("button", { name: "Remove account" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
  await dialog.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("[data-user-removed]")).toHaveText("Grace's account is removed.");
  await expect(page.locator("[data-user='grace@example.com']")).toHaveCount(0);

  await grace.reload();
  await expect(grace).toHaveURL(/\/login$/);
  await logIn(grace, "grace@example.com", "another long password");
  await expect(grace.getByText("The email address or the password is wrong.")).toBeVisible();
});
