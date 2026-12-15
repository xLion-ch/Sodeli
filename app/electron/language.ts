import { ipcMain } from "electron";
import { installMenu } from "./menu.js";
import { isLanguage, setLanguage } from "./texts.js";

/**
 * The page's language (window.sodeli.setLanguage, preload.cts), which it tells as it starts: the account's choice in
 * the settings, else the system's. The menu and the dialogs follow it.
 */
export function handleLanguageIpc(isAppPage: (url: string) => boolean): void {
  ipcMain.handle("sodeli:set-language", (event, language: unknown): void => {
    const url = event.senderFrame?.url;
    if (!url || !isAppPage(url)) throw new Error("Not the app's page");
    if (!isLanguage(language)) throw new Error("Bad language");
    if (setLanguage([language])) installMenu();
  });
}
