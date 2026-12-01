import { desktop } from "../desktop";
import type { Export } from "./exportPages";

/**
 * Hands an export to the user: in the desktop app, a save dialog (electron/files.ts); in a browser, a download. False
 * when they cancelled the dialog.
 */
export async function saveExport(file: Export): Promise<boolean> {
  if (desktop) {
    return desktop.files.save({
      name: file.name,
      kind: file.type === "application/zip" ? "zip" : file.type === "application/pdf" ? "pdf" : "markdown",
      data: file.data,
    });
  }
  download(new Blob([file.data], { type: file.type }), file.name);
  return true;
}

/**
 * Hands a file in a page to the user, as an export: a save dialog in the desktop app, a download in a browser. Never
 * opened in a tab, where a page or an image of its own could run as the app's.
 */
export async function saveFile(name: string, blob: Blob): Promise<boolean> {
  if (desktop) return desktop.files.save({ name, kind: "file", data: new Uint8Array(await blob.arrayBuffer()) });
  download(blob, name);
  return true;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  // After the click has handed the file over.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
