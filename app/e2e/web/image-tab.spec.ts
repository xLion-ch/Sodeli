import { expect, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** An image 2000 pixels wide and 1000 high, larger than the window. */
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1000"><rect width="2000" height="1000" fill="teal"/></svg>';

test("opens a page's images in tabs of their own, fitted to the window, and zooms them", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Sea");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("/image");
  await page
    .getByRole("option", { name: /^Image/ })
    .first()
    .click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Upload image").click();
  await (await chooser).setFiles({ name: "sea.svg", mimeType: "image/svg+xml", buffer: Buffer.from(SVG) });
  await expect(page.locator(".bn-editor img.bn-visual-media")).toHaveAttribute("src", /^blob:/);

  // From the image block's toolbar: a tab of its own, after the page's, named as the image.
  await page.locator(".bn-editor img.bn-visual-media").click();
  await page.getByRole("button", { name: "Open in a new tab" }).click();
  await expect(page).toHaveURL(/\/spaces\/[^/]+\/files\/[A-Za-z0-9_-]{22}$/);
  await expect(page.getByRole("tab")).toHaveText(["Sea", "sea.svg"]);
  const screen = page.locator("[data-image-screen]");
  const image = screen.getByRole("img", { name: "sea.svg" });
  await expect(image).toHaveAttribute("src", /^blob:/);

  // Fitted, then its own size, then larger.
  const zoom = screen.locator("[data-zoom]");
  await expect(zoom).not.toHaveText("100%");
  await screen.getByRole("button", { name: "Actual size" }).click();
  await expect(zoom).toHaveText("100%");
  await expect.poll(async () => Math.round((await image.boundingBox())?.width ?? 0)).toBe(2000);
  await screen.getByRole("button", { name: "Zoom in" }).click();
  await expect(zoom).toHaveText("150%");
  await screen.getByRole("button", { name: "Fit to window" }).click();
  await expect(zoom).not.toHaveText("150%");

  // The page's tab is still there, and an image in the text opens the same way.
  await page.getByRole("tab", { name: "Sea", exact: true }).click();
  await page.locator(".bn-editor [data-content-type='paragraph']").last().click();
  await page.keyboard.type("Icon ");
  await page.keyboard.type("/inline image");
  const inline = page.waitForEvent("filechooser");
  await page.getByRole("option", { name: /^Inline image/ }).click();
  await (await inline).setFiles({ name: "dot.svg", mimeType: "image/svg+xml", buffer: Buffer.from(SVG) });
  const dot = page.locator(".bn-editor [data-inline-image]");
  await dot.hover();
  await dot.getByRole("button", { name: "Open in a new tab" }).click();
  await expect(page.getByRole("tab")).toHaveText(["Sea", "dot.svg", "sea.svg"]);
  await expect(page.locator("[data-image-screen]").getByRole("img", { name: "dot.svg" })).toBeVisible();
});
