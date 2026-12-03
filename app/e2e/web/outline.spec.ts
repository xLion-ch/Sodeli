import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** A page of three chapters, each a level 1 heading with a level 2 one and a long paragraph below it. */
async function longPage(page: Page): Promise<void> {
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Handbook");
  await page.locator(".bn-editor").click();
  for (const chapter of ["Start", "Middle", "End"]) {
    await page.keyboard.type(`# ${chapter}`);
    await page.keyboard.press("Enter");
    await page.keyboard.type(`## ${chapter} details`);
    await page.keyboard.press("Enter");
    for (let line = 0; line < 25; line++) {
      await page.keyboard.type(`Line ${line}`);
      await page.keyboard.press("Enter");
    }
  }
}

test("shows the page's outline on demand, marks where the reader is, and keeps it open when pinned", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await setUpAdmin(page);
  await longPage(page);

  // Folded away: a rail of marks, one per heading.
  const outline = page.locator("[data-outline]");
  await expect(outline.locator("[data-outline-rail] > *")).toHaveCount(6);
  await expect(outline.getByRole("navigation")).toHaveCount(0);

  // Open while the pointer is over it; a heading chosen scrolls to it, and is marked as the current one.
  await outline.hover();
  const list = outline.getByRole("navigation", { name: "Outline" });
  await expect(list.getByRole("button")).toHaveText([
    "Start",
    "Start details",
    "Middle",
    "Middle details",
    "End",
    "End details",
  ]);
  await list.getByRole("button", { name: "Middle", exact: true }).click();
  await expect(list.getByRole("button", { name: "Middle", exact: true })).toHaveAttribute("aria-current", "location");
  await expect(page.locator(".bn-editor h1").filter({ hasText: "Middle" })).toBeInViewport();

  // One level only.
  await outline.getByRole("combobox", { name: "Levels" }).click();
  await outline.getByRole("option", { name: "1", exact: true }).click();
  await expect(list.getByRole("button")).toHaveText(["Start", "Middle", "End"]);

  // Gone with the pointer, unless pinned: then it stays, after a reload too, until unpinned or toggled by the keys.
  await page.mouse.move(200, 400);
  await expect(outline.getByRole("navigation")).toHaveCount(0);
  await expect(outline.locator("[data-outline-rail] > *")).toHaveCount(3);
  await page.getByRole("button", { name: "Outline", exact: true }).first().click();
  await expect(list).toBeVisible();
  await page.mouse.move(200, 400);
  await page.reload();
  await expect(page.locator("[data-outline]").getByRole("navigation")).toBeVisible();
  await page.locator(".bn-editor").click();
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await expect(page.locator("[data-outline]").getByRole("navigation")).toHaveCount(0);
});

test("opens the outline as a drawer where there's no room beside the page", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await setUpAdmin(page);
  await longPage(page);
  await expect(page.locator("[data-outline]")).toHaveCount(0);

  await page.getByRole("button", { name: "Outline" }).click();
  const drawer = page.getByRole("dialog", { name: "Outline" });
  await drawer.getByRole("button", { name: "End details" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.locator(".bn-editor h2").filter({ hasText: "End details" })).toBeInViewport();
});
