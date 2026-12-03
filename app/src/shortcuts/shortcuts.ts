import type { TextId } from "../i18n/texts";
import { DIGITS } from "./keys";

/**
 * Every keyboard shortcut of the app, in one list, which the dispatcher (useShortcut.ts) matches and the dialog of
 * shortcuts (ShortcutsDialog) shows. Keys are as keys.ts reads them: "Mod" is Cmd on Apple's systems, Ctrl elsewhere.
 *
 * The desktop app and the web differ where a browser keeps a key for itself and never lets the page see it (Mod+N,
 * Mod+T, Mod+W, Ctrl+Tab): the web takes those with Alt as well. Where a browser's own key does the same as ours
 * (Mod+[ goes back), the web uses it too.
 */
export type Action =
  | "search"
  | "newPage"
  | "newSubpage"
  | "back"
  | "forward"
  | "toggleSidebar"
  | "toggleColorScheme"
  | "toggleFavorite"
  | "toggleCompletedTasks"
  | "history"
  | "outline"
  | "exportMarkdown"
  | "exportPdf"
  | "find"
  | "newTab"
  | "closeTab"
  | "reopenTab"
  | "nextTab"
  | "previousTab"
  | "goToTab"
  | "shortcuts"
  // Shown only: handled where they apply (Shell, PageEditor, BlockNote, TableView).
  | "focusSidebar"
  | "toggleTask"
  | "moveBlock"
  | "copyLine"
  | "cutLine"
  | "pasteLine"
  | "cellMove"
  | "cellEdit"
  | "cellDone"
  | "addRowBelow"
  | "openRow";

export type Group = "general" | "pages" | "tabs" | "page" | "database";

/** Keys per platform: Apple's systems and the others, where they differ in more than Cmd and Ctrl. */
type PlatformKeys = string[] | { apple: string[]; other: string[] };

export interface Shortcut {
  action: Action;
  group: Group;
  label: TextId;
  /** The desktop app's keys, and the web's where they differ. */
  desktop: PlatformKeys;
  web?: PlatformKeys | null;
  /**
   * In the desktop app, an item of the native menu has these keys (electron/accelerators.ts), and sends the action to
   * the page as it's chosen: the page leaves them to it, so that nothing happens twice.
   */
  menu?: boolean;
  /** Handled where it applies, not by the dispatcher: listed in the dialog only. */
  local?: boolean;
}

export const SHORTCUTS: Shortcut[] = [
  { action: "search", group: "general", label: "shortcuts.search", desktop: ["Mod+K"] },
  { action: "shortcuts", group: "general", label: "shortcuts.shortcuts", desktop: ["Mod+/"], menu: true },
  { action: "toggleSidebar", group: "general", label: "shortcuts.toggleSidebar", desktop: ["Mod+\\"], menu: true },
  {
    action: "toggleColorScheme",
    group: "general",
    label: "shortcuts.toggleColorScheme",
    desktop: ["Mod+Shift+L"],
    menu: true,
  },
  { action: "back", group: "general", label: "shortcuts.back", desktop: ["Mod+["], menu: true },
  { action: "forward", group: "general", label: "shortcuts.forward", desktop: ["Mod+]"], menu: true },
  { action: "focusSidebar", group: "general", label: "shortcuts.focusSidebar", desktop: ["Escape"], local: true },

  { action: "newPage", group: "pages", label: "shortcuts.newPage", desktop: ["Mod+N"], web: ["Mod+Alt+N"], menu: true },
  {
    action: "newSubpage",
    group: "pages",
    label: "shortcuts.newSubpage",
    desktop: ["Mod+Shift+N"],
    web: ["Mod+Alt+Shift+N"],
    menu: true,
  },
  {
    action: "exportMarkdown",
    group: "pages",
    label: "shortcuts.exportMarkdown",
    desktop: ["Mod+Shift+E"],
    menu: true,
  },
  // Browsers print with Mod+P, and let a page take it: a page's PDF is what printing it would be.
  { action: "exportPdf", group: "pages", label: "shortcuts.exportPdf", desktop: ["Mod+P"], menu: true },

  { action: "newTab", group: "tabs", label: "shortcuts.newTab", desktop: ["Mod+T"], web: ["Mod+Alt+T"], menu: true },
  {
    action: "closeTab",
    group: "tabs",
    label: "shortcuts.closeTab",
    desktop: ["Mod+W"],
    web: ["Mod+Alt+W"],
    menu: true,
  },
  {
    action: "reopenTab",
    group: "tabs",
    label: "shortcuts.reopenTab",
    desktop: ["Mod+Shift+T"],
    web: ["Mod+Alt+Shift+T"],
    menu: true,
  },
  {
    action: "nextTab",
    group: "tabs",
    label: "shortcuts.nextTab",
    desktop: ["Ctrl+Tab"],
    // Browsers keep Ctrl+Tab and Cmd+Option+→. Ctrl+] is free on a Mac, Alt+] elsewhere, where Ctrl+Alt is AltGr.
    web: { apple: ["Ctrl+]"], other: ["Alt+]"] },
    menu: true,
  },
  {
    action: "previousTab",
    group: "tabs",
    label: "shortcuts.previousTab",
    desktop: ["Ctrl+Shift+Tab"],
    web: { apple: ["Ctrl+["], other: ["Alt+["] },
    menu: true,
  },
  { action: "goToTab", group: "tabs", label: "shortcuts.goToTab", desktop: [`Mod+${DIGITS}`] },

  { action: "toggleFavorite", group: "page", label: "shortcuts.toggleFavorite", desktop: ["Mod+Shift+S"] },
  { action: "history", group: "page", label: "shortcuts.history", desktop: ["Mod+Shift+H"] },
  { action: "outline", group: "page", label: "shortcuts.outline", desktop: ["Mod+Shift+O"] },
  {
    action: "toggleCompletedTasks",
    group: "page",
    label: "shortcuts.toggleCompletedTasks",
    desktop: ["Mod+Shift+X"],
  },
  // A database's view searches its rows (DatabaseView); elsewhere, browsers find in the page themselves: the web's
  // Mod+F is a shortcut only while a database's view takes it.
  { action: "find", group: "page", label: "shortcuts.find", desktop: ["Mod+F"], web: ["Mod+F"], menu: true },
  { action: "toggleTask", group: "page", label: "shortcuts.toggleTask", desktop: ["Mod+Enter"], local: true },
  {
    action: "moveBlock",
    group: "page",
    label: "shortcuts.moveBlock",
    desktop: ["Mod+Shift+ArrowUp", "Mod+Shift+ArrowDown"],
    local: true,
  },
  // With nothing selected (editor/lineClipboard.ts).
  { action: "copyLine", group: "page", label: "shortcuts.copyLine", desktop: ["Mod+C"], local: true },
  { action: "cutLine", group: "page", label: "shortcuts.cutLine", desktop: ["Mod+X"], local: true },
  { action: "pasteLine", group: "page", label: "shortcuts.pasteLine", desktop: ["Mod+V"], local: true },

  {
    action: "cellMove",
    group: "database",
    label: "shortcuts.cellMove",
    desktop: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    local: true,
  },
  { action: "cellEdit", group: "database", label: "shortcuts.cellEdit", desktop: ["Enter"], local: true },
  { action: "cellDone", group: "database", label: "shortcuts.cellDone", desktop: ["Escape"], local: true },
  { action: "addRowBelow", group: "database", label: "shortcuts.addRowBelow", desktop: ["Mod+Enter"], local: true },
  { action: "openRow", group: "database", label: "shortcuts.openRow", desktop: [" "], local: true },
];

export const GROUPS: Group[] = ["general", "pages", "tabs", "page", "database"];

/** The keys of `shortcut` in the desktop app or on the web, on Apple's systems or others: none where it has none. */
export function keysOf(shortcut: Shortcut, host: "desktop" | "web", apple: boolean): string[] {
  const keys = host === "web" && shortcut.web !== undefined ? shortcut.web : shortcut.desktop;
  if (keys === null) return [];
  return Array.isArray(keys) ? keys : apple ? keys.apple : keys.other;
}

export function isAction(value: unknown): value is Action {
  return typeof value === "string" && SHORTCUTS.some((shortcut) => shortcut.action === value);
}
