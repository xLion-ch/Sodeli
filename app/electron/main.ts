import { app, autoUpdater, BrowserWindow, session, shell, systemPreferences } from "electron";
import path from "node:path";
import { isAppUrl } from "./app-url.js";
import { handleHandoffIpc, receiveLink, registerDeepLinks } from "./handoff.js";
import { linkInArgv } from "./handoff-link.js";
import { installMenu } from "./menu.js";
import { APP_URL, handleProtocol, registerScheme } from "./protocol.js";
import { handleFileIpc } from "./files.js";
import { forwardFindResults, handleFindIpc } from "./find.js";
import { handleNotificationIpc } from "./notifications.js";
import { handleSecretsIpc } from "./secrets.js";
import { handleServerIpc } from "./server.js";
import { configuredServerUrl } from "./settings.js";
import { setLanguage } from "./texts.js";
import { initialPlacement, rememberPlacement } from "./window-state.js";
import { startUpdates } from "./updates.js";

/** npm run dev:desktop passes Vite's dev server, which proxies /api itself. Never in the packaged app. */
const devServer = app.isPackaged
  ? undefined
  : process.argv.find((arg) => arg.startsWith("--dev-server="))?.slice("--dev-server=".length);
const startUrl = devServer ? `${new URL(devServer).origin}/` : APP_URL;

app.enableSandbox();
registerScheme();
registerDeepLinks();

/** Whether the app is quitting: then its window closes for real, on macOS too (createWindow). */
let quitting = false;
app.on("before-quit", () => (quitting = true));
// An update's Restart Now closes the windows before before-quit.
autoUpdater.on("before-quit-for-update", () => (quitting = true));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Windows and Linux start a second instance for a sodeli:// link, with the link among its arguments.
  app.on("second-instance", (_event, argv) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return void createWindow();
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    const link = linkInArgv(argv);
    if (link) receiveLink(link);
  });

  app.whenReady().then(() => {
    // Chromium's locale first, which the page's navigator.languages follow, so menus and page speak alike.
    setLanguage([app.getLocale(), ...app.getPreferredSystemLanguages()]);
    installMenu();
    handleProtocol(path.join(app.getAppPath(), "dist", "index.html"), configuredServerUrl);
    handleServerIpc((url) => isAppUrl(url, startUrl));
    handleHandoffIpc((url) => isAppUrl(url, startUrl));
    handleFileIpc((url) => isAppUrl(url, startUrl));
    handleNotificationIpc((url) => isAppUrl(url, startUrl));
    handleFindIpc((url) => isAppUrl(url, startUrl));
    handleSecretsIpc((url) => isAppUrl(url, startUrl));
    // No page gets a permission it asks for, but the app's own: writing to the clipboard (a link's Copy button), and
    // the camera alone, without the microphone, which reads another device's encryption key from its QR code.
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      if (!isAppUrl(contents.getURL(), startUrl)) return callback(false);
      if (permission === "clipboard-sanitized-write") return callback(true);
      const media = "mediaTypes" in details ? (details.mediaTypes ?? []) : [];
      if (permission !== "media" || media.length === 0 || media.some((type) => type !== "video"))
        return callback(false);
      // macOS asks the user once, for the app, with NSCameraUsageDescription (electron-builder.yml).
      if (process.platform === "darwin") {
        void systemPreferences.askForMediaAccess("camera").then(callback, () => callback(false));
      } else {
        callback(true);
      }
    });
    createWindow();
    void startUpdates();

    // macOS keeps the app running when its window is closed, and the Dock icon shows it again.
    app.on("activate", () => {
      const window = BrowserWindow.getAllWindows()[0];
      if (window) window.show();
      else createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

function createWindow(): void {
  const { bounds, maximized } = initialPlacement();
  const window = new BrowserWindow({
    ...bounds,
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: "Sodeli",
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.once("ready-to-show", () => {
    if (maximized) window.maximize();
    window.show();
  });
  rememberPlacement(window);
  forwardFindResults(window);
  // On macOS, closing the window hides it while the app keeps running, as Mac apps do: its page goes on, and with it
  // tasks' reminders (src/reminders/desktopReminders.ts), which would otherwise stop until the window is opened again.
  // Quitting closes it.
  if (process.platform === "darwin") {
    window.on("close", (event) => {
      if (quitting) return;
      event.preventDefault();
      if (window.isFullScreen()) {
        window.once("leave-full-screen", () => window.hide());
        window.setFullScreen(false);
      } else {
        window.hide();
      }
    });
  }

  // The page stays on the app's own page. Links elsewhere open in the browser, if they are http, https or mailto.
  window.webContents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url, startUrl)) {
      event.preventDefault();
      openExternal(url);
    }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });

  void window.loadURL(startUrl);
}

function openExternal(url: string): void {
  if (["http:", "https:", "mailto:"].includes(new URL(url).protocol)) void shell.openExternal(url);
}
