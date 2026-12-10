import { expect, type Page, test } from "@playwright/test";
import { resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

/** An image 80 pixels wide and 40 high. */
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="red"/></svg>';

/** Pastes an image file where the focus is, as copying one from a file manager does. */
async function pasteImage(page: Page, name: string): Promise<void> {
  await page.evaluate(`(() => {
    const data = new DataTransfer();
    data.items.add(new File([${JSON.stringify(SVG)}], ${JSON.stringify(name)}, { type: "image/svg+xml" }));
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  })()`);
}

test("puts images into the text from the slash menu and by pasting, and sizes them by their handle", async ({
  page,
}) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.getByRole("textbox", { name: "Title" }).fill("Icons");
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Red ");
  await page.keyboard.type("/inline image");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("option", { name: /^Inline image/ }).click();
  await (await chooser).setFiles({ name: "red.svg", mimeType: "image/svg+xml", buffer: Buffer.from(SVG) });

  const paragraph = page.locator(".bn-editor [data-content-type='paragraph']").first();
  const images = paragraph.locator("[data-inline-image] img");
  await expect(images).toHaveCount(1);
  await expect(images.first()).toHaveAttribute("src", /^blob:/);
  await expect(paragraph).toContainText("Red");

  // Pasted into a line with text: into it.
  await page.keyboard.type(" and ");
  await pasteImage(page, "red-again.svg");
  await expect(images).toHaveCount(2);

  // Into an empty line: an image block, as before.
  await page.keyboard.press("Enter");
  await pasteImage(page, "block.svg");
  await expect(page.locator(".bn-editor img.bn-visual-media")).toHaveCount(1);
  await expect(page.locator(".bn-editor [data-inline-image]")).toHaveCount(2);

  // Narrower by its handle, after a reload too, once the image block's toolbar has gone.
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("toolbar")).toHaveCount(0);
  const first = images.first();
  await expect.poll(async () => (await first.boundingBox())?.width).toBe(80);
  await first.hover({ force: true });
  const handle = page.getByRole("slider", { name: "Image width" }).first();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await first.boundingBox())?.width ?? 0)).toBe(40);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");
  await page.reload();
  const kept = page.locator(".bn-editor [data-inline-image] img").first();
  await expect.poll(async () => Math.round((await kept.boundingBox())?.width ?? 0)).toBe(40);
});

test("puts an image dropped onto a line with text into it", async ({ page }) => {
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Drop it here");
  const paragraph = page.locator(".bn-editor [data-content-type='paragraph']").first();
  const box = (await paragraph.getByText("Drop it here").boundingBox())!;
  await page.evaluate(`(() => {
    const data = new DataTransfer();
    data.items.add(new File([${JSON.stringify(SVG)}], "dropped.svg", { type: "image/svg+xml" }));
    const at = { clientX: ${box.x + 30}, clientY: ${box.y + box.height / 2}, bubbles: true, cancelable: true, dataTransfer: data };
    const target = document.elementFromPoint(at.clientX, at.clientY);
    target.dispatchEvent(new DragEvent("dragover", at));
    target.dispatchEvent(new DragEvent("drop", at));
  })()`);
  await expect(paragraph.locator("[data-inline-image] img")).toHaveAttribute("alt", "dropped.svg");
  await expect(page.locator(".bn-editor img.bn-visual-media")).toHaveCount(0);
});

test("copies an image, in the text or a block of its own, from its right-click menu", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await setUpAdmin(page);
  const before = page.url();
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(before);
  await page.locator(".bn-editor").click();
  await page.keyboard.type("Red ");
  await pasteImage(page, "inline.svg");
  const inline = page.locator(".bn-editor [data-inline-image] img");
  const block = page.locator(".bn-editor img.bn-visual-media");
  await expect(inline).toHaveCount(1);
  await page.keyboard.press("Enter");
  await pasteImage(page, "block.svg");
  await expect(block).toHaveCount(1);
  // Once the image block's toolbar has gone, which would cover the line above.
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("toolbar")).toHaveCount(0);

  /** The clipboard's image: its kind and size. */
  const clipboardImage = () =>
    page.evaluate(`(async () => {
      const [item] = await navigator.clipboard.read();
      if (!item?.types.includes("image/png")) return null;
      const bitmap = await createImageBitmap(await item.getType("image/png"));
      return { width: bitmap.width, height: bitmap.height };
    })()`);

  for (const image of [inline, block]) {
    await page.evaluate(`navigator.clipboard.writeText("nothing yet")`);
    const box = (await image.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
    await page.locator("[data-context-menu]").getByRole("menuitem", { name: "Copy image" }).click();
    await expect.poll(clipboardImage).toEqual({ width: 80, height: 40 });
    await expect(page.locator("[data-context-menu]")).toHaveCount(0);
  }

  // In the text, the browser's own menu, for copying and pasting text.
  const text = (await page.locator(".bn-editor [data-content-type='paragraph']").first().boundingBox())!;
  await page.mouse.click(text.x + 8, text.y + text.height / 2, { button: "right" });
  await expect(page.locator("[data-context-menu]")).toHaveCount(0);
});
