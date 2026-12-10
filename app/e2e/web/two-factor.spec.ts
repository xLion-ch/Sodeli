import { expect, test } from "@playwright/test";
import { ADMIN, logIn, logOut, resetDatabase, setUpAdmin, totp } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("turns on two-factor login, which then asks for a code or a recovery code", async ({ page }) => {
  await setUpAdmin(page);
  await page.goto("/settings?tab=security");
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByRole("img", { name: "QR code for the authenticator app" })).toBeVisible();
  const secret = (await dialog.locator("code").innerText()).replace(/\s/g, "");

  await dialog.getByLabel("Code from the app").fill("000000");
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(dialog.getByText("This code isn't right.")).toBeVisible();
  await dialog.getByLabel("Code from the app").fill(totp(secret));
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(dialog.getByText("Keep these recovery codes somewhere safe")).toBeVisible();
  const codes = await dialog.locator("code").allInnerTexts();
  expect(codes).toHaveLength(10);
  await dialog.getByRole("button", { name: "I've saved them" }).click();
  await expect(page.getByText("Recovery codes left: 10")).toBeVisible();

  // With a code from the app: the next time step's, since the one that turned it on is used up.
  await logOut(page);
  await logIn(page);
  await expect(page.getByText("Enter the code from your authenticator app")).toBeVisible();
  await page.getByLabel("Code").fill(totp(secret, 1));
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();

  // With a recovery code, which works once.
  await logOut(page);
  await logIn(page);
  await page.getByLabel("Code").fill(codes[0]!);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
  await page.goto("/settings?tab=security");
  await expect(page.getByText("Recovery codes left: 9")).toBeVisible();
});
