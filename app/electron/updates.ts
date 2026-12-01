import { app, BrowserWindow, dialog, autoUpdater as squirrel, shell, type MessageBoxOptions } from "electron";
import type { AppUpdater, UpdateCheckResult } from "electron-updater";
import { automaticUpdates, saveAutomaticUpdates } from "./settings.js";
import { t } from "./texts.js";

/**
 * Updates from Sodeli's GitHub releases through electron-updater, as PDFLion's updates.js does. CI makes a release of
 * every push to main, with the update files electron-builder writes next to the installers. The packaged app checks
 * 10 s after launch and every 6 hours, while automatic checks are on, downloads a newer release in the background,
 * checks its SHA-512 against those files, and asks whether to restart now.
 *
 * - macOS: Squirrel.Mac installs the .zip when Sodeli quits, or at once with Restart Now, and only if it satisfies
 *   the running app's designated requirement, which scripts/after-sign.js makes the bundle ID.
 * - Windows: the NSIS installer installs it silently when Sodeli quits, or at once with Restart Now.
 * - Linux: dpkg installs the .deb through pkexec, which asks for an administrator's password. So only Restart Now
 *   installs it, never a quit.
 *
 * Releases have no signature, so whoever can publish one on xLion-ch/Sodeli can run code on every installed copy.
 *
 * In development, updates are off unless a test points the app at a local feed with
 * --sodeli-update-config=<app-update.yml>. The packaged app ignores that switch.
 */
const isMac = process.platform === "darwin";
const isWindows = process.platform === "win32";
const isLinux = process.platform === "linux";

const RELEASES_URL = "https://github.com/xLion-ch/Sodeli/releases/tag/";
const FIRST_CHECK_DELAY_MS = 10_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Squirrel.Mac's error for an app it can't replace: on a disk image, or run from Downloads. */
const READ_ONLY_VOLUME = /read-only volume/i;

const testConfig = app.isPackaged ? "" : app.commandLine.getSwitchValue("sodeli-update-config");

/** Whether this copy updates itself: a packaged build, or the development app pointed at a local feed. */
export const hasUpdater = app.isPackaged || testConfig !== "";

let updaterPromise: Promise<AppUpdater> | undefined;
let checkTimer: NodeJS.Timeout | undefined;
/** Versions the user chose Later for, which only the menu offers again. */
const postponed = new Set<string>();
let checkingFromMenu = false;
let offering = false;
let restarting = false;
/** macOS: the version electron-updater last handed to Squirrel.Mac, and whether Squirrel.Mac has it ready. */
let handedOver = "";
let squirrelReady = false;

/** Where Check for Updates… is, for the texts that name it. */
function checkForUpdatesPath(): string {
  const plain = (label: string) => label.replace(/&(&?)/g, "$1");
  return t("menu.path", {
    menu: isMac ? app.name : plain(t("menu.help")),
    item: plain(t("menu.checkForUpdates")),
  });
}

/** Must run once the app is ready. */
export function startUpdates(): void {
  if (!hasUpdater) return;
  scheduleChecks();
  // A quit as Windows ends the session would start the installer while Windows ends every process. So then quitting
  // installs nothing, and the next launch offers the update again.
  if (isWindows) {
    app.on("browser-window-created", (_event, window) => {
      const skipInstalling = () => void updaterPromise?.then((updater) => (updater.autoInstallOnAppQuit = false));
      window.on("query-session-end", skipInstalling).on("session-end", skipInstalling);
    });
  }
}

export function automaticChecks(): boolean {
  return automaticUpdates();
}

export function setAutomaticChecks(automatic: boolean): void {
  saveAutomaticUpdates(automatic);
  if (hasUpdater) scheduleChecks();
}

/**
 * Check for Updates…: checks, downloads what it finds and offers it, also a version the user chose Later for. Unlike
 * an automatic check, it says when Sodeli is up to date, and when something failed.
 */
export async function checkForUpdates(): Promise<void> {
  if (!hasUpdater || checkingFromMenu) return;
  checkingFromMenu = true;
  let result: UpdateCheckResult | null;
  try {
    try {
      result = await (await getUpdater()).checkForUpdates();
    } catch {
      await showMessage({ type: "warning", message: t("update.checkFailed"), detail: t("update.checkFailedDetail") });
      return;
    }
    if (!result?.isUpdateAvailable) {
      await showMessage({
        type: "info",
        message: t("update.upToDate"),
        detail: t("update.upToDateDetail", { version: app.getVersion() }),
      });
      return;
    }
    const { version } = result.updateInfo;
    try {
      await result.downloadPromise;
      if (isMac) await whenSquirrelReady();
    } catch (error) {
      // On macOS, an error after electron-updater handed the update over is Squirrel.Mac's.
      await showMessage(
        isMac && handedOver === version
          ? squirrelFailed(version, error)
          : {
              type: "warning",
              message: t("update.downloadFailed", { version }),
              detail: t("update.tryAgainLater"),
            },
      );
      return;
    }
  } finally {
    checkingFromMenu = false;
  }
  await offer(result.updateInfo.version);
}

function scheduleChecks(): void {
  clearTimeout(checkTimer);
  if (!automaticChecks()) return;
  const check = () => {
    void checkInBackground();
    checkTimer = setTimeout(check, CHECK_INTERVAL_MS);
  };
  checkTimer = setTimeout(check, FIRST_CHECK_DELAY_MS);
}

/** An automatic check, which says nothing unless an update downloaded: the update-downloaded listener offers it. */
async function checkInBackground(): Promise<void> {
  try {
    const result = await (await getUpdater()).checkForUpdates();
    await result?.downloadPromise;
  } catch {
    // electron-updater logs it.
  }
}

function getUpdater(): Promise<AppUpdater> {
  updaterPromise ??= createUpdater();
  return updaterPromise;
}

/** Loads electron-updater, a CommonJS module, only once it's needed. */
async function createUpdater(): Promise<AppUpdater> {
  const { default: updaterModule } = await import("electron-updater");
  // Not its autoUpdater, which picks the Linux updater by a file only the .deb has.
  const updater: AppUpdater = isMac
    ? new updaterModule.MacUpdater()
    : isWindows
      ? new updaterModule.NsisUpdater()
      : new updaterModule.DebUpdater();
  updater.autoDownload = true;
  updater.allowDowngrade = false;
  updater.allowPrerelease = false;
  // On macOS also what hands the update to Squirrel.Mac as soon as electron-updater has it.
  updater.autoInstallOnAppQuit = !isLinux;
  updater.disableWebInstaller = true;
  // electron-updater sends every check an ID it keeps, for staged rollouts, which Sodeli doesn't do. GitHub would see
  // the same ID from each copy wherever it is.
  updater.requestHeaders = { "x-user-staging-id": "" };
  if (testConfig) {
    updater.forceDevUpdateConfig = true;
    updater.updateConfigPath = testConfig;
  }

  if (isMac) {
    // electron-updater's update-downloaded comes once it has the zip, Squirrel.Mac's once the update can install.
    updater.on("update-downloaded", ({ version }: { version: string }) => {
      handedOver = version;
      squirrelReady = false;
    });
    squirrel.on("update-downloaded", () => {
      squirrelReady = true;
      if (!checkingFromMenu && !postponed.has(handedOver)) void offer(handedOver);
    });
  } else {
    updater.on("update-downloaded", ({ version }: { version: string }) => {
      if (!checkingFromMenu && !postponed.has(version)) void offer(version);
    });
  }
  return updater;
}

/** macOS: resolves once Squirrel.Mac has the update, and rejects with its error. */
function whenSquirrelReady(): Promise<void> {
  if (squirrelReady) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const ready = () => {
      squirrel.off("error", fail);
      resolve();
    };
    const fail = (error: Error) => {
      squirrel.off("update-downloaded", ready);
      reject(error);
    };
    squirrel.once("update-downloaded", ready).once("error", fail);
  });
}

function squirrelFailed(version: string, error: unknown): MessageBoxOptions {
  if (READ_ONLY_VOLUME.test(String((error as Error | undefined)?.message))) {
    return {
      type: "warning",
      message: t("update.readOnly", { version }),
      detail: t("update.readOnlyDetail", { checkForUpdates: checkForUpdatesPath() }),
    };
  }
  return {
    type: "warning",
    message: t("update.notInstallable", { version }),
    detail: t("update.notInstallableDetail"),
  };
}

/** Asks whether to install a downloaded update now. Release Notes opens the release on GitHub and asks again. */
async function offer(version: string): Promise<void> {
  if (offering || restarting) return;
  offering = true;
  const restartNow = t("update.restartNow");
  const later = t("update.later");
  const releaseNotes = t("update.releaseNotes");
  // Each platform's order: Restart Now where Save goes, Later where Cancel goes.
  const buttons = isMac
    ? [restartNow, later, releaseNotes]
    : isWindows
      ? [restartNow, releaseNotes, later]
      : [releaseNotes, later, restartNow];
  let choice: string;
  try {
    do {
      const { response } = await showMessage({
        type: "info",
        message: t("update.ready", { version }),
        detail: isLinux
          ? t("update.readyPassword", { checkForUpdates: checkForUpdatesPath() })
          : t("update.readyOnQuit"),
        buttons,
        defaultId: buttons.indexOf(restartNow),
        cancelId: buttons.indexOf(later),
        noLink: true,
      });
      choice = buttons[response] ?? later;
      // A link built from the version, which electron-updater checked, not one from the release's text.
      if (choice === releaseNotes) void shell.openExternal(RELEASES_URL + encodeURIComponent(`v${version}`));
    } while (choice === releaseNotes);
  } finally {
    offering = false;
  }
  if (choice === later) postponed.add(version);
  else await restart(version);
}

/**
 * Restart Now: installs, quits and starts the new version. Sodeli has nothing unsaved to ask about yet: once pages
 * sync (Phase 2), changes still waiting to be pushed stay on the device, in the local store.
 */
async function restart(version: string): Promise<void> {
  if (restarting) return;
  restarting = true;
  if (await install()) return;
  restarting = false;
  await showMessage({
    type: "warning",
    message: t("update.notInstalled", { version }),
    detail: isLinux
      ? t("update.notInstalledPassword", { checkForUpdates: checkForUpdatesPath() })
      : t("update.notInstalledAgain", { checkForUpdates: checkForUpdatesPath() }),
  });
}

/** Whether installing started, and Sodeli quits: not when, on Linux, the password prompt was cancelled. */
async function install(): Promise<boolean> {
  const updater = await getUpdater();
  let failed = false;
  const fail = () => (failed = true);
  updater.on("error", fail);
  try {
    updater.quitAndInstall(true, true);
  } finally {
    updater.off("error", fail);
  }
  return !failed;
}

function showMessage(options: MessageBoxOptions) {
  const window = BrowserWindow.getFocusedWindow();
  return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);
}
