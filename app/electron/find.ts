import { type BrowserWindow, ipcMain } from "electron";

/**
 * Find in the page (Edit › Find…, src/components/FindBar.tsx), which a browser has of its own and the desktop app
 * through Chromium's findInPage: the page asks with the text, only the app's own page and only for itself, and hears
 * of the matches through "sodeli:found".
 */
export function handleFindIpc(isAppPage: (url: string) => boolean): void {
  ipcMain.handle("sodeli:find", (event, request: unknown): void => {
    const url = event.senderFrame?.url;
    if (!url || !isAppPage(url)) throw new Error("Not the app's page");
    if (typeof request !== "object" || request === null) throw new Error("No request");
    const { text, forward, start } = request as { text?: unknown; forward?: unknown; start?: unknown };
    if (typeof text !== "string" || text.length > 1000) throw new Error("Bad text");
    if (text === "") return event.sender.stopFindInPage("clearSelection");
    // Electron's findNext is true for a new search, false to step through its matches.
    event.sender.findInPage(text, { forward: forward !== false, findNext: start === true });
  });

  ipcMain.handle("sodeli:find-stop", (event): void => {
    const url = event.senderFrame?.url;
    if (!url || !isAppPage(url)) throw new Error("Not the app's page");
    event.sender.stopFindInPage("keepSelection");
  });
}

/** Tells the window's page how many matches there are, and which one is shown. */
export function forwardFindResults(window: BrowserWindow): void {
  window.webContents.on("found-in-page", (_event, result) => {
    window.webContents.send("sodeli:found", { active: result.activeMatchOrdinal, matches: result.matches });
  });
}
