import { expect, test } from "@playwright/test";
import { ADMIN, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("emails an invitation's link, and shows it when the email couldn't be sent", async ({ page }) => {
  await setUpAdmin(page);
  await page.goto("/settings?tab=admin");
  await page.getByLabel("Email (optional)").fill("not an address");
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByText("That isn't an email address.")).toBeVisible();

  // The test server's SMTP server never answers (support/env.ts).
  await page.getByLabel("Email (optional)").fill("grace@example.com");
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.locator("[data-invitation-emailed=false]")).toHaveText(
    "The email to grace@example.com couldn't be sent. Copy the link now and send it yourself: it won't be shown again.",
  );
  expect(await page.locator("input[readonly]").inputValue()).toMatch(/\/join\/[\w-]{43}$/);
  // The address names it among the open invitations.
  await expect(page.getByText("grace@example.com", { exact: true })).toBeVisible();
});

test("reminders by email are the account's choice, off until turned on", async ({ page }) => {
  // A server that sends reminders as well as emails.
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...config, reminders: { publicKey: "B".repeat(87) } } });
  });
  await setUpAdmin(page);
  await page.goto("/settings");
  const email = page.getByRole("switch", { name: "Remind me by email too" });
  await expect(email).not.toBeChecked();
  await expect(page.getByText(`To ${ADMIN.email}, for the tasks of all my spaces.`)).toBeVisible();
  // Checked once the store has the change.
  await email.click();
  await expect(email).toBeChecked();
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.reload();
  await expect(page.getByRole("switch", { name: "Remind me by email too" })).toBeChecked();
  // The app asks for its config again now and then: one may still be on its way.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
