import { expect, type Page, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

async function newPage(page: Page, title: string): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
}

test("turns $…$ into a formula in the text, changed from its editor, which syncs", async ({ page, browser }) => {
  await setUpAdmin(page);
  await newPage(page, "Physics");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Energy: $E = mc^2$ and US$5 stays");
  const formulas = page.locator(".bn-editor [data-inline-math]");
  await expect(formulas).toHaveCount(1);
  await expect(formulas.first()).toHaveAttribute("data-inline-math", "E = mc^2");
  await expect(formulas.first().locator("math")).toBeVisible();
  await expect(page.locator(".bn-editor [data-content-type=paragraph]").first()).toContainText("and US$5 stays");

  // A click opens its LaTeX.
  await formulas.first().click();
  const source = page.locator("[data-math-editor]").getByRole("textbox", { name: "LaTeX" });
  await expect(source).toHaveValue("E = mc^2");
  await source.fill("a^2 + b^2 = c^2");
  await source.press("Enter");
  await expect(formulas.first()).toHaveAttribute("data-inline-math", "a^2 + b^2 = c^2");

  // The slash menu's, in German too.
  await page.locator(".bn-editor [data-content-type=paragraph]").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /formel");
  await page.getByRole("option", { name: /^Inline formula/ }).click();
  await expect(source).toBeVisible();
  await source.fill("\\sqrt{2}");
  await page.locator("[data-math-editor]").getByRole("button", { name: "Done" }).click();
  await expect(formulas).toHaveCount(2);
  await expect(formulas.nth(1)).toHaveAttribute("data-inline-math", "\\sqrt{2}");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.getByRole("navigation").getByRole("link", { name: "Physics" }).click();
  await expect(other.locator(".bn-editor [data-inline-math] math")).toHaveCount(2);
});

test("writes a formula block, shown in display style, in Markdown and as a picture in the PDF", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Integrals");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/formula");
  await page.getByRole("option", { name: /^Formula/ }).click();
  const source = page.locator(".bn-editor [data-math-block]").getByRole("textbox", { name: "LaTeX" });
  await expect(source).toBeFocused();
  await page.keyboard.type("\\int_0^1 x^2 \\, dx = \\frac{1}{3}");
  await page.keyboard.press("Escape");
  await expect(source).toHaveCount(0);
  const formula = page.locator(".bn-editor [data-math-block]");
  await expect(formula).toHaveAttribute("data-math-block", "\\int_0^1 x^2 \\, dx = \\frac{1}{3}");
  await expect(formula.locator('math[display="block"]')).toBeVisible();

  // A click shows its source again.
  await formula.locator("math").click();
  await expect(source).toHaveValue("\\int_0^1 x^2 \\, dx = \\frac{1}{3}");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [markdown] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "This page", exact: true }).first().click(),
  ]);
  expect(readFileSync((await markdown.path())!, "utf8")).toContain("$$\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n$$");

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.locator("[data-export-pdf]").click();
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.locator("[data-pdf-export-run]").click()]);
  const data = readFileSync((await pdf.path())!).toString("latin1");
  // Its picture, not its LaTeX.
  expect(data).toContain("/Subtype /Image");
  expect(data).not.toContain("int_0");
});

test("opens a formula as the cursor goes into it, and goes on past it", async ({ page }) => {
  await setUpAdmin(page);
  await newPage(page, "Algebra");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Then $x^2$ holds");
  const formula = page.locator(".bn-editor [data-inline-math]");
  await expect(formula).toHaveAttribute("data-inline-math", "x^2");
  const source = page.locator("[data-math-editor]").getByRole("textbox", { name: "LaTeX" });

  // From the right, ← opens it; Enter keeps it, and the cursor goes on left of it.
  await page.keyboard.press("End");
  for (let i = 0; i < " holds".length; i++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(source).toBeFocused();
  await source.fill("x^3");
  await source.press("Enter");
  await expect(formula).toHaveAttribute("data-inline-math", "x^3");
  await page.keyboard.type("!");
  await expect(page.locator(".bn-editor [data-content-type=paragraph]").first()).toContainText("Then !");

  // From the left, →, and → at the end of its source leaves it right of it.
  await page.keyboard.press("ArrowRight");
  await expect(source).toBeFocused();
  await source.press("End");
  await source.press("ArrowRight");
  await expect(source).toHaveCount(0);
  await page.keyboard.type("~");
  await expect(page.locator(".bn-editor [data-content-type=paragraph]").first()).toContainText("~ holds");

  // A formula block opens as ↓ lands on it, and ↓ at the end of its source goes on below it.
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/formula");
  await page.getByRole("option", { name: /^Formula/ }).click();
  const block = page.locator(".bn-editor [data-math-block]").getByRole("textbox", { name: "LaTeX" });
  await page.keyboard.type("a+b");
  await page.keyboard.press("ArrowDown");
  await expect(block).toHaveCount(0);
  await page.keyboard.type("After");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect(block).toBeFocused();
  await expect(block).toHaveValue("a+b");
});
