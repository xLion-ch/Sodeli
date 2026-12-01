/**
 * The keys of the menu's items that send an action to the page (menu.ts), as src/shortcuts/shortcuts.ts lists them
 * for the desktop app with `menu: true`: accelerators.test.ts keeps both in step. CmdOrCtrl is Cmd on macOS and Ctrl
 * on Windows and Linux, as the page's "Mod".
 */
export const ACCELERATORS = {
  shortcuts: "CmdOrCtrl+/",
  toggleSidebar: "CmdOrCtrl+\\",
  toggleColorScheme: "CmdOrCtrl+Shift+L",
  back: "CmdOrCtrl+[",
  forward: "CmdOrCtrl+]",
  newPage: "CmdOrCtrl+N",
  newSubpage: "CmdOrCtrl+Shift+N",
  exportMarkdown: "CmdOrCtrl+Shift+E",
  exportPdf: "CmdOrCtrl+Shift+P",
  newTab: "CmdOrCtrl+T",
  closeTab: "CmdOrCtrl+W",
  reopenTab: "CmdOrCtrl+Shift+T",
  nextTab: "Ctrl+Tab",
  previousTab: "Ctrl+Shift+Tab",
  find: "CmdOrCtrl+F",
} as const;

export type MenuAction = keyof typeof ACCELERATORS;
