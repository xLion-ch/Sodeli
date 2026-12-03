/**
 * What the desktop app's preload (electron/preload.cts) gives the page, as window.sodeli. Undefined in a browser.
 */
export interface DesktopApi {
  platform: string;
  server: {
    get(): Promise<{ url: string | null; suggestion: string | null }>;
    set(
      url: string,
    ): Promise<{ ok: true; url: string } | { ok: false; error: "invalid" | "insecure" | "unreachable" | "not-sodeli" }>;
  };
  onNavigate(callback: (path: string) => void): () => void;
  files: {
    save(file: { name: string; kind: "markdown" | "zip" | "pdf" | "file"; data: Uint8Array }): Promise<boolean>;
  };
  /** A native notification, a task's reminder, which opens `path` in the app when clicked. */
  notify(message: { title: string; body: string; path: string }): Promise<boolean>;
  /**
   * The system's encryption for the account's key (electron/secrets.ts): null where it has none. Missing in desktop
   * apps from before it.
   */
  secrets?: {
    protect(text: string): Promise<Uint8Array | null>;
    unprotect(bytes: Uint8Array): Promise<string | null>;
  };
  /** The menu's File › Export as Markdown… and Export as PDF…. */
  onExport(callback: (format: "markdown" | "pdf") => void): () => void;
  /** The menu's items that have keyboard shortcuts, as the page's actions (src/shortcuts/shortcuts.ts). */
  onShortcut(callback: (action: string) => void): () => void;
  /** Find in the page (FindBar), through Chromium's findInPage. */
  find: {
    find(text: string, options: { forward: boolean; start: boolean }): Promise<void>;
    stop(): Promise<void>;
    onResult(callback: (result: { active: number; matches: number }) => void): () => void;
  };
  auth: {
    passkeyInBrowser(): Promise<boolean>;
    onHandoff(callback: (handoff: { code: string; verifier: string }) => void): () => void;
  };
}

export const desktop: DesktopApi | undefined =
  typeof window === "undefined" ? undefined : (window as { sodeli?: DesktopApi }).sodeli;

/** Whether the desktop app has yet to be told its server. Always false in a browser, whose server is its own. */
export async function needsServer(): Promise<boolean> {
  return desktop ? (await desktop.server.get()).url === null : false;
}
