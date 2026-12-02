import { fromBase64Url, fromUtf8, toBase64Url, utf8 } from "./bytes";
import { keyBytes } from "./key";

/**
 * What's encrypted with the account's key: WebCrypto alone, AES-256-GCM with keys derived from it by
 * HKDF-SHA-256, with the account's random salt and one `info` per use, so that no use shares another's key. The keys
 * are non-extractable: the app encrypts and decrypts with them, and keeps them in IndexedDB, without ever reading
 * them out.
 *
 * Every sealed thing is a random 12-byte IV, then the ciphertext with its tag. Its additional data names where it
 * belongs (aad*() below), so that the server can't move it elsewhere: it no longer opens there.
 */

/** The uses a key is derived for. "check" seals only the known text that tells a right key from a wrong one. */
export const PURPOSES = ["records", "files", "versions", "reminders", "check"] as const;
export type Purpose = (typeof PURPOSES)[number];
export type Keys = Record<Purpose, CryptoKey>;

/** A sealed value: this, then base64url of the IV, the ciphertext and its tag. */
export const SEALED = "enc1:";
const IV_BYTES = 12;
/** What sealing adds to a file: its IV and its tag. */
export const SEALED_OVERHEAD = IV_BYTES + 16;
const CHECK_TEXT = "sodeli-key-check";

/** A new account's salt, base64url. */
export function newSalt(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
}

/** The keys the account's key and salt make. */
export async function deriveKeys(key: string, salt: string): Promise<Keys> {
  const base = await crypto.subtle.importKey("raw", keyBytes(key), "HKDF", false, ["deriveKey"]);
  const saltBytes = fromBase64Url(salt);
  const entries = await Promise.all(
    PURPOSES.map(async (purpose) => {
      const derived = await crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: saltBytes, info: utf8(`sodeli:${purpose}`) },
        base,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
      return [purpose, derived] as const;
    }),
  );
  return Object.fromEntries(entries) as Keys;
}

export async function sealBytes(
  key: CryptoKey,
  bytes: Uint8Array<ArrayBuffer>,
  aad: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(aad) }, key, bytes),
  );
  const out = new Uint8Array(IV_BYTES + sealed.length);
  out.set(iv);
  out.set(sealed, IV_BYTES);
  return out;
}

/** Throws when the bytes weren't sealed with this key for this place, or were changed since. */
export async function openBytes(
  key: CryptoKey,
  sealed: Uint8Array<ArrayBuffer>,
  aad: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (sealed.length < SEALED_OVERHEAD) throw new Error("Too short to be sealed");
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: sealed.subarray(0, IV_BYTES), additionalData: utf8(aad) },
      key,
      sealed.subarray(IV_BYTES),
    ),
  );
}

/** A JSON value, whatever its type, sealed as a whole into a string. */
export async function sealValue(key: CryptoKey, value: unknown, aad: string): Promise<string> {
  return SEALED + toBase64Url(await sealBytes(key, utf8(JSON.stringify(value ?? null)), aad));
}

/** The JSON value a sealed string holds. Throws as openBytes() does, or for a string that isn't sealed. */
export async function openValue(key: CryptoKey, sealed: string, aad: string): Promise<unknown> {
  if (!isSealed(sealed)) throw new Error("Not sealed");
  return JSON.parse(fromUtf8(await openBytes(key, fromBase64Url(sealed.slice(SEALED.length)), aad))) as unknown;
}

export function isSealed(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(SEALED);
}

/** The check the server keeps: a known text sealed with the key, which only the right key opens. */
export function makeCheck(keys: Keys): Promise<string> {
  return sealValue(keys.check, CHECK_TEXT, aadCheck());
}

/** Whether the keys open the account's check: whether they're the account's. */
export async function opensCheck(keys: Keys, check: string): Promise<boolean> {
  try {
    return (await openValue(keys.check, check, aadCheck())) === CHECK_TEXT;
  } catch {
    return false;
  }
}

// Where a sealed thing belongs: its additional data.

export function aadField(space: string, record: string, field: string): string {
  return `sodeli:record:${space}:${record}:${field}`;
}

export function aadVersion(space: string, version: string, page: string): string {
  return `sodeli:version:${space}:${version}:${page}`;
}

export function aadFile(space: string, file: string): string {
  return `sodeli:file:${space}:${file}`;
}

export function aadFileName(space: string, file: string): string {
  return `sodeli:file-name:${space}:${file}`;
}

export function aadReminder(space: string, record: string): string {
  return `sodeli:reminder:${space}:${record}`;
}

function aadCheck(): string {
  return "sodeli:check";
}
