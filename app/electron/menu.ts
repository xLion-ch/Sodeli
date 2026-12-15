import { app, BrowserWindow, Menu, shell, type MenuItemConstructorOptions } from "electron";
import { ACCELERATORS, type MenuAction } from "./accelerators.js";
import { t, type TextId } from "./texts.js";
import { automaticChecks, checkForUpdates, hasUpdater, setAutomaticChecks } from "./updates.js";

/**
 * The native application menu, as in PDFLion: the menu bar on macOS, each window's on Windows and Linux. Standard
 * items use Electron's roles. Settings… opens the page's settings: in the app menu with ⌘, on macOS, and in File with
 * Ctrl+, on Windows and Linux. The items with keyboard shortcuts (accelerators.ts) send their action to the page
 * (src/shortcuts), which leaves those keys to the menu. A "&" in a label marks the access key on Windows and Linux,
 * which macOS drops.
 */
const isMac = process.platform === "darwin";
const isLinux = process.platform === "linux";

const REPOSITORY_URL = "https://github.com/xLion-ch/Sodeli";

export function installMenu(): void {
  app.setAboutPanelOptions({
    applicationName: app.name,
    applicationVersion: app.getVersion(),
    // Otherwise macOS adds the bundle's build number: Electron's in development, the version again once packaged.
    ...(isMac ? { version: "" } : {}),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template()));
}

/** Sends the page to one of its paths, as its links would: the focused window's, else the first. */
function navigate(path: string): void {
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  if (!window) return;
  window.show();
  window.webContents.send("sodeli:navigate", path);
}

/**
 * Asks the page to export (src/export): as Markdown, the page it shows, or everything; as PDF, the page it shows, both
 * with its subpages.
 */
function exportAs(format: "markdown" | "pdf"): void {
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  if (!window) return;
  window.show();
  window.webContents.send("sodeli:export", format);
}

/**
 * An item that sends its action to the page (src/shortcuts), with the action's keys: the focused window's page, else
 * the first's. The page leaves these keys to the menu.
 */
function actionItem(action: MenuAction, label: TextId): MenuItemConstructorOptions {
  return {
    label: t(label),
    accelerator: ACCELERATORS[action],
    click: () => {
      const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      if (!window) return;
      window.show();
      window.webContents.send("sodeli:shortcut", action);
    },
  };
}

function settingsItem(): MenuItemConstructorOptions {
  return { label: t("menu.settings"), accelerator: "CmdOrCtrl+,", click: () => navigate("/settings") };
}

function template(): MenuItemConstructorOptions[] {
  return [
    ...onMac<MenuItemConstructorOptions>({
      role: "appMenu",
      submenu: [
        { role: "about", label: t("menu.about", { app: app.name }) },
        ...updateMenuItems(),
        { type: "separator" },
        settingsItem(),
        { type: "separator" },
        { role: "services", label: t("menu.services") },
        { type: "separator" },
        { role: "hide", label: t("menu.hide", { app: app.name }) },
        { role: "hideOthers", label: t("menu.hideOthers") },
        { role: "unhide", label: t("menu.showAll") },
        { type: "separator" },
        { role: "quit", label: t("menu.quitApp", { app: app.name }) },
      ],
    }),
    {
      label: t("menu.file"),
      submenu: [
        actionItem("newPage", "menu.newPage"),
        actionItem("newSubpage", "menu.newSubpage"),
        actionItem("newTab", "menu.newTab"),
        { type: "separator" },
        {
          label: t("menu.exportMarkdown"),
          accelerator: ACCELERATORS.exportMarkdown,
          click: () => exportAs("markdown"),
        },
        { label: t("menu.exportPdf"), accelerator: ACCELERATORS.exportPdf, click: () => exportAs("pdf") },
        { type: "separator" },
        actionItem("reopenTab", "menu.reopenTab"),
        // Closing the last tab closes the window, as in a browser (src/components/Shell.tsx).
        actionItem("closeTab", "menu.closeTab"),
        { role: "close", label: t("menu.closeWindow"), accelerator: "CmdOrCtrl+Shift+W" },
        // Windows: Exit, without a shortcut, since Alt+F4 closes the window and closing the last one quits. Linux
        // apps have Quit, with the role's Ctrl+Q.
        ...onWindowsAndLinux<MenuItemConstructorOptions>(
          { type: "separator" },
          settingsItem(),
          { type: "separator" },
          { role: "quit", label: isLinux ? t("menu.quit") : t("menu.exit") },
        ),
      ],
    },
    {
      label: t("menu.edit"),
      submenu: [
        { role: "undo", label: t("menu.undo") },
        { role: "redo", label: t("menu.redo") },
        { type: "separator" },
        { role: "cut", label: t("menu.cut") },
        { role: "copy", label: t("menu.copy") },
        { role: "paste", label: t("menu.paste") },
        ...onMac<MenuItemConstructorOptions>({ role: "pasteAndMatchStyle", label: t("menu.pasteAndMatchStyle") }),
        { role: "delete", label: t("menu.delete") },
        ...onWindowsAndLinux<MenuItemConstructorOptions>({ type: "separator" }),
        { role: "selectAll", label: t("menu.selectAll") },
        { type: "separator" },
        actionItem("find", "menu.find"),
        ...onMac<MenuItemConstructorOptions>(
          { type: "separator" },
          {
            label: t("menu.speech"),
            submenu: [
              { role: "startSpeaking", label: t("menu.startSpeaking") },
              { role: "stopSpeaking", label: t("menu.stopSpeaking") },
            ],
          },
        ),
      ],
    },
    {
      label: t("menu.view"),
      submenu: [
        actionItem("toggleSidebar", "menu.toggleSidebar"),
        actionItem("toggleColorScheme", "menu.toggleColorScheme"),
        { type: "separator" },
        actionItem("back", "menu.back"),
        actionItem("forward", "menu.forward"),
        { type: "separator" },
        actionItem("nextTab", "menu.nextTab"),
        actionItem("previousTab", "menu.previousTab"),
        { type: "separator" },
        { role: "resetZoom", label: t("menu.actualSize") },
        { role: "zoomIn", label: t("menu.zoomIn") },
        { role: "zoomOut", label: t("menu.zoomOut") },
        { type: "separator" },
        // ⌃⌘F on macOS, F11 on Windows and Linux.
        { role: "togglefullscreen", label: t("menu.fullScreen") },
        ...(app.isPackaged
          ? []
          : ([{ type: "separator" }, { role: "reload" }, { role: "toggleDevTools" }] as MenuItemConstructorOptions[])),
      ],
    },
    // Windows and Linux apps have no Window menu: the title bar minimizes and closes.
    ...onMac<MenuItemConstructorOptions>({
      role: "window",
      label: t("menu.window"),
      submenu: [
        { role: "minimize", label: t("menu.minimize") },
        { role: "zoom", label: t("menu.zoom") },
        { type: "separator" },
        { role: "front", label: t("menu.bringAllToFront") },
      ],
    }),
    {
      role: "help",
      label: t("menu.help"),
      submenu: [
        actionItem("shortcuts", "menu.shortcuts"),
        { type: "separator" },
        { label: t("menu.gitHub"), click: () => void shell.openExternal(REPOSITORY_URL) },
        // On macOS, they and About are in the app menu.
        ...onWindowsAndLinux<MenuItemConstructorOptions>(
          ...updateMenuItems(),
          { type: "separator" },
          { role: "about", label: t("menu.about", { app: app.name }) },
        ),
      ],
    },
  ];
}

/**
 * Check for Updates… and the checkbox for automatic checks, where Sodeli updates itself (updates.ts): after About in
 * the app menu on macOS, at the end of Help on Windows and Linux.
 */
function updateMenuItems(): MenuItemConstructorOptions[] {
  if (!hasUpdater) return [];
  return [
    { type: "separator" },
    { label: t("menu.checkForUpdates"), click: () => void checkForUpdates() },
    {
      label: t("menu.automaticUpdates"),
      type: "checkbox",
      checked: automaticChecks(),
      // Electron has flipped `checked` by then.
      click: (item) => setAutomaticChecks(item.checked),
    },
  ];
}

function onMac<T>(...items: T[]): T[] {
  return isMac ? items : [];
}

function onWindowsAndLinux<T>(...items: T[]): T[] {
  return isMac ? [] : items;
}
