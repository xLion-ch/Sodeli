import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { markAsDownloaded } from "./quarantine.js";
import { t } from "./texts.js";

/** The largest file the page may have saved: an export of everything, or a file in a page, with room to spare. */
const MAX_BYTES = 512 * 1024 * 1024;

/**
 * The page saves files, such as the Markdown or PDF export or a file in a page, through window.sodeli.files (preload.cts): a save dialog, where
 * the user picks the place, starting in Downloads with the file's name. Only the app's own page may ask, with a name
 * and the file's bytes, of a kind the dialog knows. The saved file is marked as a download (quarantine.ts).
 */
export function handleFileIpc(isAppPage: (url: string) => boolean): void {
  ipcMain.handle("sodeli:save-file", async (event, file: unknown): Promise<boolean> => {
    const url = event.senderFrame?.url;
    if (!url || !isAppPage(url)) throw new Error("Not the app's page");
    if (typeof file !== "object" || file === null) throw new Error("No file");
    const { name, kind, data } = file as { name?: unknown; kind?: unknown; data?: unknown };
    if (typeof name !== "string" || name.length === 0 || name.length > 255) throw new Error("Bad name");
    if (kind !== "markdown" && kind !== "zip" && kind !== "pdf" && kind !== "file") throw new Error("Bad kind");
    if (!(data instanceof Uint8Array) || data.byteLength > MAX_BYTES) throw new Error("Bad data");

    const window = BrowserWindow.fromWebContents(event.sender);
    const options = {
      // Only the name: the page never chooses where.
      defaultPath: path.join(app.getPath("downloads"), path.basename(name)),
      // A file in a page may be of any kind: no filter.
      filters:
        kind === "file"
          ? []
          : [
              kind === "markdown"
                ? { name: t("files.markdown"), extensions: ["md"] }
                : kind === "pdf"
                  ? { name: t("files.pdf"), extensions: ["pdf"] }
                  : { name: t("files.zip"), extensions: ["zip"] },
            ],
    };
    const { canceled, filePath } = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    if (canceled || !filePath) return false;
    await writeFile(filePath, data);
    await markAsDownloaded(filePath);
    return true;
  });
}
