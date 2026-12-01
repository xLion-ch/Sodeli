import { BrowserWindow, screen } from "electron";
import { placeWindow, type Rectangle } from "./placement.js";
import { saveWindowPlacement, windowPlacement } from "./settings.js";

export const DEFAULT_SIZE = { width: 1280, height: 840 };

/** Where a new window opens, and whether maximized: where the last one was left (placement.ts). */
export function initialPlacement(): { bounds: Rectangle; maximized: boolean } {
  const remembered = windowPlacement();
  const primary = screen.getPrimaryDisplay();
  const displays = [primary, ...screen.getAllDisplays().filter((display) => display.id !== primary.id)];
  const bounds = placeWindow(
    remembered?.bounds ?? null,
    DEFAULT_SIZE,
    displays.map((display) => display.workArea),
    BrowserWindow.getAllWindows().map((window) => window.getNormalBounds()),
  );
  return { bounds, maximized: remembered?.maximized ?? false };
}

/** Remembers the window's normal bounds and whether it's maximized, as it changes, and as it closes. */
export function rememberPlacement(window: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    clearTimeout(timer);
    if (window.isDestroyed() || window.isFullScreen() || window.isMinimized()) return;
    saveWindowPlacement({ bounds: window.getNormalBounds(), maximized: window.isMaximized() });
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  window.on("resize", later).on("move", later).on("maximize", save).on("unmaximize", save).on("close", save);
}
