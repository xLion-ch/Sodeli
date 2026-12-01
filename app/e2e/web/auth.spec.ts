import { expect, test } from "@playwright/test";
import { SETUP_CODE } from "../support/env";
import { ADMIN, logIn, logOut, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("a fresh server sets up its admin with the setup code", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel("Setup code").fill("not the code");
  await page.getByLabel("Name").fill(ADMIN.name);
  await page.getByLabel("Email address").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create the admin account" }).click();
  await expect(page.getByText("The password needs at least 10 characters.")).toBeVisible();

  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Create the admin account" }).click();
  await expect(page.getByText("This isn't the setup code in config.php.")).toBeVisible();

  await page.getByLabel("Setup code").fill(SETUP_CODE);
  await page.getByRole("button", { name: "Create the admin account" }).click();
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();

  // Once there's an admin, the setup is gone.
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/$/);
});

test("logs out, and in with the password", async ({ page }) => {
  await setUpAdmin(page);
  await logOut(page);

  await logIn(page, ADMIN.email, "a wrong password");
  await expect(page.getByText("The email address or the password is wrong.")).toBeVisible();

  await logIn(page);
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
  // A reload keeps the device logged in.
  await page.reload();
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
});

test("an unknown path shows Not found", async ({ page }) => {
  await page.goto("/nowhere/at/all");
  await expect(page.getByText("Nothing here")).toBeVisible();
});

test("the shell folds its sidebar away on a phone", async ({ page }) => {
  await setUpAdmin(page);
  await page.setViewportSize({ width: 390, height: 760 });
  // Folded away, the sidebar sits beside the screen.
  await expect(page.getByText("No pages yet.")).not.toBeInViewport();

  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();

  await expect(page.getByText("No pages yet.")).toBeInViewport();
});
