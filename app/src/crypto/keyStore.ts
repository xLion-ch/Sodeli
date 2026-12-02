import { desktop } from "../desktop";
import { result, transact } from "../store/db";
import type { LocalStore } from "../store/store";
import { deriveKeys, type Keys, opensCheck } from "./cipher";
import { setKeys } from "./keyring";

/**
 * The account's key on this device, in the account's IndexedDB database, which logging out deletes:
 * the keys derived from it, as non-extractable CryptoKeys, which the app and the service worker (reminders) use; and
 * the key itself, so that the settings can show it again for another device. The desktop app keeps the key encrypted
 * by the system (Electron's safeStorage) where it can; the browser as it is. It protects the server's copy, not this
 * device's.
 */
export interface StoredEncryption {
  salt: string;
  check: string;
  keys: Keys;
  /** The key: as it is, or as the desktop app's system encrypted it. */
  key: string | { protected: Uint8Array };
}

/** Where meta keeps it. public/sw.js reads `keys.reminders` from here too. */
const META = "encryption";

/** The account's encryption as the server last said: its state, salt and check (Account\Encryption). */
export interface AccountEncryption {
  state: "off" | "enabling" | "on" | "disabling";
  salt: string | null;
  check: string | null;
}

export const ENCRYPTION_OFF: AccountEncryption = { state: "off", salt: null, check: null };
const ACCOUNT = "accountEncryption";

export async function loadStoredEncryption(store: LocalStore): Promise<StoredEncryption | null> {
  return transact(store.db, ["meta"], "readonly", async (transaction) => {
    const stored = (await result(transaction.objectStore("meta").get(META))) as StoredEncryption | undefined;
    return stored ?? null;
  });
}

/** The keys on this device, or null where there are none, and makes them the keyring's. */
export async function loadKeys(store: LocalStore): Promise<Keys | null> {
  const keys = (await loadStoredEncryption(store))?.keys ?? null;
  setKeys(store.name, keys);
  return keys;
}

/**
 * Takes the key typed, pasted or scanned on this device: derives its keys with the account's salt, and keeps them if
 * they open the account's check. False when it's another key.
 */
export async function takeKey(store: LocalStore, key: string, salt: string, check: string): Promise<boolean> {
  const keys = await deriveKeys(key, salt);
  if (!(await opensCheck(keys, check))) return false;
  await keepKey(store, key, salt, check, keys);
  return true;
}

/** Keeps a key and its keys on this device, as a new one is made, or another's taken. */
export async function keepKey(store: LocalStore, key: string, salt: string, check: string, keys: Keys): Promise<void> {
  const stored: StoredEncryption = { salt, check, keys, key: await protect(key) };
  await transact(store.db, ["meta"], "readwrite", (transaction) => {
    transaction.objectStore("meta").put(stored, META);
  });
  setKeys(store.name, keys);
  store.changed();
}

/** The key, to show it again. Null when this device has none, or the system can't decrypt it any more. */
export async function readKey(store: LocalStore): Promise<string | null> {
  const stored = await loadStoredEncryption(store);
  if (!stored) return null;
  if (typeof stored.key === "string") return stored.key;
  return (await desktop?.secrets?.unprotect(stored.key.protected)) ?? null;
}

/** Forgets the key here: the account's encryption was turned off, or reset with another key. */
export async function forgetKey(store: LocalStore): Promise<void> {
  await transact(store.db, ["meta"], "readwrite", (transaction) => {
    transaction.objectStore("meta").delete(META);
  });
  setKeys(store.name, null);
  store.changed();
}

/** The account's encryption as the server last said it, kept for offline. */
export async function loadAccountEncryption(store: LocalStore): Promise<AccountEncryption> {
  return transact(store.db, ["meta"], "readonly", async (transaction) => {
    const stored = (await result(transaction.objectStore("meta").get(ACCOUNT))) as AccountEncryption | undefined;
    return stored ?? ENCRYPTION_OFF;
  });
}

/**
 * Keeps what the server says of the account's encryption. A key here that isn't the account's any more (turned off,
 * or reset with another) is forgotten.
 */
export async function keepAccountEncryption(store: LocalStore, encryption: AccountEncryption): Promise<void> {
  const before = await loadAccountEncryption(store);
  const stored = await loadStoredEncryption(store);
  await transact(store.db, ["meta"], "readwrite", (transaction) => {
    transaction.objectStore("meta").put(encryption, ACCOUNT);
  });
  if (stored && (encryption.state === "off" || stored.salt !== encryption.salt || stored.check !== encryption.check)) {
    await forgetKey(store);
  } else if (JSON.stringify(before) !== JSON.stringify(encryption)) {
    store.changed();
  }
}

/** Reads what the server answered: anything else counts as off. */
export function toAccountEncryption(value: unknown): AccountEncryption {
  const { state, salt, check } = (value ?? {}) as Partial<Record<keyof AccountEncryption, unknown>>;
  if (state !== "enabling" && state !== "on" && state !== "disabling") return ENCRYPTION_OFF;
  return { state, salt: typeof salt === "string" ? salt : null, check: typeof check === "string" ? check : null };
}

async function protect(key: string): Promise<StoredEncryption["key"]> {
  const sealed = await desktop?.secrets?.protect(key).catch(() => null);
  return sealed ? { protected: sealed } : key;
}
