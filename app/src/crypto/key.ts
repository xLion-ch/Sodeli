/**
 * The account's encryption key: 32 characters of Crockford's base32, 160 random bits, made on the
 * device and never sent to the server. It's shown in groups of four, `7K3Q-9XMD-…`, and read back ignoring case,
 * spaces and dashes, and Crockford's look-alikes (I and L as 1, O as 0). Another device takes it typed, pasted, or
 * from a QR code that holds `sodeli-key:1:` and the 32 characters.
 */

/** Crockford's base32: no I, L, O or U. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const KEY_LENGTH = 32;
/** 160 bits: 32 characters of 5 bits each. */
const KEY_BYTES = 20;
const QR_PREFIX = "sodeli-key:1:";

/** A new key, from crypto.getRandomValues. */
export function generateKey(): string {
  return encode(crypto.getRandomValues(new Uint8Array(KEY_BYTES)));
}

/** The key as it's shown: in groups of four, joined by dashes. */
export function formatKey(key: string): string {
  return key.match(/.{1,4}/g)?.join("-") ?? key;
}

/** The key that text holds, typed or pasted, as 32 characters; null if it holds none. */
export function parseKey(text: string): string | null {
  const key = text.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  if (key.length !== KEY_LENGTH) return null;
  for (const char of key) if (!ALPHABET.includes(char)) return null;
  return key;
}

/** The key's 20 bytes, which keys are derived from. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(KEY_BYTES);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of key) {
    buffer = (buffer << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = (buffer >> bits) & 0xff;
    }
  }
  return bytes;
}

/** What the key's QR code holds. */
export function keyQrText(key: string): string {
  return QR_PREFIX + key;
}

/** The key a scanned QR code holds, or null when it's another code. */
export function keyFromQr(text: string): string | null {
  return text.startsWith(QR_PREFIX) ? parseKey(text.slice(QR_PREFIX.length)) : null;
}

function encode(bytes: Uint8Array): string {
  let key = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      key += ALPHABET[(buffer >> bits) & 31];
    }
  }
  return key;
}
