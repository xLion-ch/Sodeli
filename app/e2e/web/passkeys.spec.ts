import { expect, test } from "@playwright/test";
import { ADMIN, addPasskey, addVirtualAuthenticator, logOut, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("adds a passkey, which logs in on its own", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await setUpAdmin(page);
  await addPasskey(page);

  await logOut(page);
  await page.getByRole("button", { name: "Log in with a passkey" }).click();

  await expect(page.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();
  await page.goto("/settings?tab=security");
  await expect(page.getByText(/^Last used /)).toBeVisible();
});

test("a removed passkey logs in no more", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await setUpAdmin(page);
  await addPasskey(page);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No passkeys yet.")).toBeVisible();

  await logOut(page);
  await page.getByRole("button", { name: "Log in with a passkey" }).click();

  await expect(page.getByText("This passkey wasn't accepted.")).toBeVisible();
});
