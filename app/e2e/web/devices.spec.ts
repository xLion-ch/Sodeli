import { expect, test } from "@playwright/test";
import { ADMIN, logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("logs out another device, which notices on its next request", async ({ page, browser }) => {
  await setUpAdmin(page);
  const other = await browser.newPage();
  await logIn(other);
  await expect(other.getByText(`Welcome, ${ADMIN.name}`)).toBeVisible();

  await page.goto("/settings?tab=security");
  await expect(page.getByText(/^Last active/)).toHaveCount(2);
  // The first row is the other device, the most recently seen.
  await page.getByRole("button", { name: "Log out" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Log out" }).click();
  await expect(page.getByText(/^Last active/)).toHaveCount(1);

  await other.reload();
  await expect(other).toHaveURL(/\/login$/);
});
