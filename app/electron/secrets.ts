import { ipcMain, safeStorage } from "electron";

/** The longest text the page may have kept: the account's encryption key, 32 characters, with room to spare. */
const MAX_TEXT = 256;
const MAX_BYTES = 4096;

/**
 * The page keeps the account's encryption key (src/crypto/keyStore.ts) encrypted by the system, through
 * window.sodeli.secrets (preload.cts): Electron's safeStorage, which uses the Keychain on macOS, DPAPI on Windows, and
 * a secret service such as GNOME's or KDE's wallet on Linux. Where Linux has none, safeStorage would only obscure it
 * with a fixed password ("basic_text"): then this answers null, and the page keeps the key as a browser does. Only the
 * app's own page may ask. The bytes stay in the page's IndexedDB, which logging out deletes.
 *
 * Unverified on Windows and Linux.
 */
export function handleSecretsIpc(isAppPage: (url: string) => boolean): void {
  ipcMain.handle("sodeli:protect", async (event, text: unknown): Promise<Uint8Array | null> => {
    check(event.senderFrame?.url, isAppPage);
    if (typeof text !== "string" || text.length === 0 || text.length > MAX_TEXT) throw new Error("Bad text");
    if (!(await available())) return null;
    return new Uint8Array(await safeStorage.encryptStringAsync(text));
  });
  ipcMain.handle("sodeli:unprotect", async (event, bytes: unknown): Promise<string | null> => {
    check(event.senderFrame?.url, isAppPage);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
      throw new Error("Bad bytes");
    }
    if (!(await available())) return null;
    try {
      return (await safeStorage.decryptStringAsync(Buffer.from(bytes))).result;
    } catch {
      // Encrypted by another system key, such as on another computer: gone.
      return null;
    }
  });
}

function check(url: string | undefined, isAppPage: (url: string) => boolean): void {
  if (!url || !isAppPage(url)) throw new Error("Not the app's page");
}

async function available(): Promise<boolean> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
  return process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text";
}
