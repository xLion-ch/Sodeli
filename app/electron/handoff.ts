import { app, BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { parseHandoffLink } from "./handoff-link.js";
import { SCHEME } from "./protocol.js";
import { configuredServerUrl } from "./settings.js";

/**
 * Passkeys through the system browser, since they belong to the server's domain and the page is sodeli://app. The
 * app makes a secret verifier and a state, and opens the server's /desktop-login with the state and the verifier's
 * SHA-256. After a passkey login there, the page opens sodeli://auth?code=…&state=…, which the system hands to the
 * app. With the state matching, the page gets the code and the verifier, which the server swaps for a device token
 * (POST /api/auth/handoff). A link alone, without the verifier, logs nobody in.
 */
const VALID_MS = 10 * 60 * 1000;

let pending: { state: string; verifier: string; expires: number } | null = null;

/**
 * Makes the app the system's handler of sodeli:// links. Only when packaged: a development run would make the bare
 * Electron the handler. On macOS, links come as open-url, which may come before the app is ready.
 */
export function registerDeepLinks(): void {
  if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME);
  app.on("open-url", (event, url) => {
    event.preventDefault();
    void app.whenReady().then(() => receiveLink(url));
  });
}

export function handleHandoffIpc(isAppPage: (url: string) => boolean): void {
  ipcMain.handle("sodeli:passkey-in-browser", async (event: IpcMainInvokeEvent) => {
    const url = event.senderFrame?.url;
    if (!url || !isAppPage(url)) throw new Error("Not the app's page");
    const server = configuredServerUrl();
    if (!server) return false;
    const verifier = randomBytes(32).toString("base64url");
    const state = randomBytes(32).toString("base64url");
    pending = { state, verifier, expires: Date.now() + VALID_MS };
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    await shell.openExternal(`${server}/desktop-login?${new URLSearchParams({ state, challenge })}`);
    return true;
  });
}

/** A sodeli:// link from the system: a login's code for the page, if it answers the login the app started. */
export function receiveLink(url: string): void {
  const link = parseHandoffLink(url);
  if (!link || !pending || pending.expires < Date.now() || link.state !== pending.state) return;
  const { verifier } = pending;
  pending = null;
  const window = BrowserWindow.getAllWindows()[0];
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  window.webContents.send("sodeli:handoff", { code: link.code, verifier });
}
