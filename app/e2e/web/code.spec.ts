import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("colours a code block as its language, chosen by ``` and from its menu", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.locator(".bn-editor").click();
  await page.keyboard.type("```php ");
  await page.keyboard.type('<?php echo "Hi";');

  const block = page.locator(".bn-editor [data-content-type='codeBlock']");
  const language = block.locator("select");
  await expect(language).toHaveValue("php");
  // Shiki's colours, a token at a time.
  await expect(block.locator("code .shiki").first()).toBeVisible();
  expect(await block.locator("code .shiki").count()).toBeGreaterThan(2);

  await language.selectOption({ label: "Python" });
  await expect(language).toHaveValue("python");
  await page.reload();
  await expect(page.locator(".bn-editor [data-content-type='codeBlock'] select")).toHaveValue("python");
  await expect(page.locator(".bn-editor [data-content-type='codeBlock'] code .shiki").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("shows a code block of a language it doesn't know as plain text, and keeps its language", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.locator(".bn-editor").click();
  await page.keyboard.type("```cobol ");
  await page.keyboard.type("DISPLAY 'HI'.");
  const block = page.locator(".bn-editor [data-content-type='codeBlock']");
  await expect(block.locator("select")).toHaveValue("text");
  await expect(block.locator("code")).toHaveText("DISPLAY 'HI'.");
  expect(errors).toEqual([]);
});
