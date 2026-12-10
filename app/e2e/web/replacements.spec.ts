import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("replaces while typing, as the settings say: Sodeli's own unless turned off, and the account's own", async ({
  page,
}) => {
  await setUpAdmin(page);
  await page.getByRole("button", { name: "New page" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Notes");
  const notes = page.url();
  await page.keyboard.press("Enter");
  const paragraph = page.locator(".bn-editor [data-content-type=paragraph]").first();
  await page.keyboard.type("a -> b... (c)");
  await expect(paragraph).toHaveText("a → b… ©");

  await page.goto("/settings");
  const arrow = page.getByRole("switch", { name: "-> becomes →" });
  await expect(arrow).toBeChecked();
  await arrow.click();
  // Checked once the store has the change.
  await expect(arrow).not.toBeChecked();
  await page.getByRole("textbox", { name: "Typed" }).fill("kr");
  await page.getByRole("textbox", { name: "Becomes" }).fill("Kind regards");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.locator("[data-own-replacement='kr']")).toContainText("Kind regards");

  await page.goto(notes);
  await page.locator(".bn-editor [data-content-type=paragraph]").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x -> y, kr, ok");
  await expect(page.locator(".bn-editor [data-content-type=paragraph]").nth(1)).toHaveText("x -> y, Kind regards, ok");

  await page.goto("/settings");
  await page.getByRole("button", { name: "Remove kr" }).click();
  await expect(page.locator("[data-own-replacement]")).toHaveCount(0);
});
