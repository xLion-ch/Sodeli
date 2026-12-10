/** Where a page's image menu (ImageMenu.tsx) opens, and for which image. */
export interface ImageMenuAt {
  x: number;
  y: number;
  image: HTMLImageElement;
}

/**
 * The image a right-click was on, if it was on one of a page's images: a block's, or one in the text, its handle
 * included. Null while it isn't loaded.
 */
export function imageAt(target: EventTarget | null): HTMLImageElement | null {
  if (!(target instanceof Element)) return null;
  const image =
    target instanceof HTMLImageElement && target.closest("[data-content-type='image']")
      ? target
      : target.closest("[data-inline-image]")?.querySelector("img");
  return image instanceof HTMLImageElement && image.currentSrc !== "" ? image : null;
}

/**
 * Puts an image on the clipboard as a PNG, the one kind of image every browser writes there, drawn from the image as
 * it's shown: its file is already this page's, decrypted if it was. The PNG is passed as a promise, so that Safari
 * still counts the write as the click's.
 */
export function copyImage(image: HTMLImageElement): Promise<void> {
  return navigator.clipboard.write([new ClipboardItem({ "image/png": imagePng(image) })]);
}

/** An image drawn into a PNG, at its own size, or as shown when it has none (an SVG without one). */
export async function imagePng(image: HTMLImageElement): Promise<Blob> {
  if (!image.complete) await image.decode();
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No PNG"))), "image/png"),
  );
}
