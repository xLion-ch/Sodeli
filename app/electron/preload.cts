// The page's only window into the desktop: window.sodeli. Sandboxed, so CommonJS, with electron's renderer modules
// alone. Expose small, checked functions here, never ipcRenderer itself.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("sodeli", {
  platform: process.platform,
  server: {
    /** {url, suggestion}: the server the user chose, or null, and the one to suggest. */
    get: () => ipcRenderer.invoke("sodeli:server-get"),
    /** Checks the server and keeps it: {ok: true, url} or {ok: false, error}. */
    set: (url: string) => ipcRenderer.invoke("sodeli:server-set", String(url)),
  },
  /** Calls back with a path the menu sends the page to, such as "/settings". Answers a function that stops it. */
  onNavigate: (callback: (path: string) => void) => {
    const listener = (_event: unknown, path: unknown) => {
      if (typeof path === "string" && path.startsWith("/")) callback(path);
    };
    ipcRenderer.on("sodeli:navigate", listener);
    return () => void ipcRenderer.removeListener("sodeli:navigate", listener);
  },
  files: {
    /** Saves a file where the user picks, in a save dialog: true once saved, false if they cancelled. */
    save: (file: { name: string; kind: "markdown" | "zip" | "pdf" | "file"; data: Uint8Array }) =>
      ipcRenderer.invoke("sodeli:save-file", { name: String(file.name), kind: file.kind, data: file.data }),
  },
  /** Shows a notification (a task's reminder), which opens `path` when clicked: false where the system has none. */
  notify: (message: { title: string; body: string; path: string }) =>
    ipcRenderer.invoke("sodeli:notify", {
      title: String(message.title),
      body: String(message.body),
      path: String(message.path),
    }),
  /** Keeps a secret (the account's encryption key) encrypted by the system: null where it has no way to. */
  secrets: {
    protect: (text: string) => ipcRenderer.invoke("sodeli:protect", String(text)),
    unprotect: (bytes: Uint8Array) => ipcRenderer.invoke("sodeli:unprotect", bytes),
  },
  /** Calls back with "markdown" or "pdf" when the menu asks to export. Answers a function that stops it. */
  onExport: (callback: (format: "markdown" | "pdf") => void) => {
    const listener = (_event: unknown, format: unknown) => callback(format === "pdf" ? "pdf" : "markdown");
    ipcRenderer.on("sodeli:export", listener);
    return () => void ipcRenderer.removeListener("sodeli:export", listener);
  },
  /** Calls back with an action the menu chose, such as "newPage" (src/shortcuts). Answers a function that stops it. */
  onShortcut: (callback: (action: string) => void) => {
    const listener = (_event: unknown, action: unknown) => {
      if (typeof action === "string") callback(action);
    };
    ipcRenderer.on("sodeli:shortcut", listener);
    return () => void ipcRenderer.removeListener("sodeli:shortcut", listener);
  },
  find: {
    /** Finds `text` in the page: `start` begins a search, else it steps to the next match (or the previous). */
    find: (text: string, options: { forward: boolean; start: boolean }) =>
      ipcRenderer.invoke("sodeli:find", {
        text: String(text),
        forward: options.forward === true,
        start: options.start === true,
      }),
    /** Ends the search, keeping the match selected. */
    stop: () => ipcRenderer.invoke("sodeli:find-stop"),
    /** Calls back with the match shown and how many there are. Answers a function that stops it. */
    onResult: (callback: (result: { active: number; matches: number }) => void) => {
      const listener = (_event: unknown, result: { active?: unknown; matches?: unknown }) => {
        if (typeof result?.active === "number" && typeof result.matches === "number") {
          callback({ active: result.active, matches: result.matches });
        }
      };
      ipcRenderer.on("sodeli:found", listener);
      return () => void ipcRenderer.removeListener("sodeli:found", listener);
    },
  },
  auth: {
    /** Opens the server's passkey login in the system browser: false when there's no server yet. */
    passkeyInBrowser: () => ipcRenderer.invoke("sodeli:passkey-in-browser"),
    /** Calls back with {code, verifier} once the browser handed the login over. Answers a function that stops it. */
    onHandoff: (callback: (handoff: { code: string; verifier: string }) => void) => {
      const listener = (_event: unknown, handoff: { code: string; verifier: string }) => callback(handoff);
      ipcRenderer.on("sodeli:handoff", listener);
      return () => void ipcRenderer.removeListener("sodeli:handoff", listener);
    },
  },
});
