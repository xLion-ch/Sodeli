import { expect, test } from "@playwright/test";
import { logIn, logOut, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("changes the account's language in the settings, on its other devices too", async ({ page, browser }) => {
  await setUpAdmin(page);
  await page.goto("/settings");
  const synced = page.waitForResponse(
    (response) =>
      response.url().includes("/api/") &&
      response.request().method() === "POST" &&
      (response.request().postData() ?? "").includes("appLanguage"),
  );
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Deutsch" }).click();
  await expect(page.getByRole("heading", { name: "Einstellungen", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await synced;

  // Another device takes it at its next start, once it has synced.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await expect(other.locator("html")).toHaveAttribute("lang", "en");
  await expect.poll(() => other.evaluate("localStorage.getItem('sodeli.language.sodeli-1')")).toBe("de");
  await other.reload();
  await expect(other.locator("html")).toHaveAttribute("lang", "de");

  await page.getByRole("combobox", { name: "Sprache" }).click();
  await page.getByRole("option", { name: "Automatisch (English)" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();

  // Logging out forgets it with the rest of the account.
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect.poll(() => page.evaluate("localStorage.getItem('sodeli.language.sodeli-1')")).toBe("en");
  await page.goto("/");
  await logOut(page);
  await expect.poll(() => page.evaluate("localStorage.getItem('sodeli.language.sodeli-1')")).toBeNull();
});
