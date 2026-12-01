import { BrowserWindow, ipcMain, Notification } from "electron";

/** The notifications shown, kept so that their clicks still reach us once they're out of the page's hands. */
const shown = new Set<Notification>();

/**
 * The page's notifications (window.sodeli.notify, preload.cts): tasks' reminders, which the desktop app shows by itself
 * while a window is open, having no push service (src/reminders/desktopReminders.ts). Only the app's own page may ask,
 * with a short title and text and a path of the app, which a click opens in its window.
 */
export function handleNotificationIpc(isAppPage: (url: string) => boolean): void {
  ipcMain.handle("sodeli:notify", (event, message: unknown): boolean => {
    const url = event.senderFrame?.url;
    if (!url || !isAppPage(url)) throw new Error("Not the app's page");
    if (typeof message !== "object" || message === null) throw new Error("No message");
    const { title, body, path } = message as { title?: unknown; body?: unknown; path?: unknown };
    if (typeof title !== "string" || title.length === 0 || title.length > 300) throw new Error("Bad title");
    if (typeof body !== "string" || body.length > 300) throw new Error("Bad body");
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.length > 300) {
      throw new Error("Bad path");
    }
    if (!Notification.isSupported()) return false;

    const notification = new Notification({ title, body });
    shown.add(notification);
    notification.on("click", () => {
      shown.delete(notification);
      const window = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getAllWindows()[0];
      if (!window || window.isDestroyed()) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      window.webContents.send("sodeli:navigate", path);
    });
    notification.on("close", () => shown.delete(notification));
    notification.show();
    return true;
  });
}
