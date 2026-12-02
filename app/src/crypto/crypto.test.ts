import { describe, expect, it } from "vitest";
import raw from "../../../server/tests/fixtures/plaintext-fields.json?raw";
import { fromBase64Url, toBase64Url } from "./bytes";
import {
  aadField,
  aadReminder,
  deriveKeys,
  isSealed,
  makeCheck,
  newSalt,
  openBytes,
  openValue,
  opensCheck,
  sealBytes,
  sealValue,
} from "./cipher";
import { formatKey, generateKey, keyBytes, keyFromQr, keyQrText, parseKey } from "./key";
import { isSealedField, openFields, sealFields } from "./records";

/**
 * Sealed with Node's own crypto (hkdfSync, aes-256-gcm) and a fixed IV, from the key and salt below: the app must open
 * what another implementation of the same scheme seals.
 */
const VECTOR = {
  key: "7K3Q9XMDA1B2C3D4E5F6G7H8J9KAMBNC",
  bytes: "3cc774f68d5056260da4715e681e289266aa2eac",
  salt: "AAECAwQFBgcICQoLDA0ODw",
  field: "enc1:oKGio6SlpqeoqaqruD6l_zTFR8Xi3Wi6Db_ZhFf5j2g0XaPSx7E_6Cv4uxL2OtzyZF5FpG9-edwRUQmXcHuc",
  check: "enc1:oKGio6SlpqeoqaqrMZejYK3X8xQIwAMmj2h6_JTEozQ06yXAb27hPzAHHdUaIA",
  reminder: "enc1:oKGio6Slpqeoqaqrr0XBhbxvUThD2p6D6LRRUcag2yQAumrlIkVpe1bXtlcrDpBTqGqQO_5MBc_FYGgOV_dg",
};

const fixtures = JSON.parse(raw) as {
  plain: Record<string, string[] | "*">;
  cases: { type: string; set: Record<string, unknown>; sealed: string[] }[];
};

describe("the key", () => {
  it("is 32 characters of Crockford's base32", () => {
    const key = generateKey();
    expect(key).toMatch(/^[0-9A-HJKMNP-TV-Z]{32}$/);
    expect(generateKey()).not.toBe(key);
  });

  it("shows in groups of four, and reads back ignoring case, spaces, dashes and look-alikes", () => {
    expect(formatKey(VECTOR.key)).toBe("7K3Q-9XMD-A1B2-C3D4-E5F6-G7H8-J9KA-MBNC");
    expect(parseKey(" 7k3q-9xmd a1b2-c3d4-e5f6-g7h8-j9ka-mbnc ")).toBe(VECTOR.key);
    expect(parseKey("7K3Q-9XMD-AIB2-C3D4-E5F6-G7H8-J9KA-MBNC")).toBe(VECTOR.key);
    expect(parseKey("OK3Q9XMDA1B2C3D4E5F6G7H8J9KAMBNL")).toBe("0K3Q9XMDA1B2C3D4E5F6G7H8J9KAMBN1");
    expect(parseKey("7K3Q-9XMD")).toBeNull();
    expect(parseKey("UK3Q9XMDA1B2C3D4E5F6G7H8J9KAMBNC")).toBeNull();
  });

  it("is 160 bits", () => {
    expect([...keyBytes(VECTOR.key)].map((byte) => byte.toString(16).padStart(2, "0")).join("")).toBe(VECTOR.bytes);
  });

  it("travels in a QR code of its own", () => {
    expect(keyQrText(VECTOR.key)).toBe(`sodeli-key:1:${VECTOR.key}`);
    expect(keyFromQr(keyQrText(VECTOR.key))).toBe(VECTOR.key);
    expect(keyFromQr(`otpauth://totp/x?secret=${VECTOR.key}`)).toBeNull();
  });
});

describe("sealing", () => {
  it("opens what another implementation sealed", async () => {
    const keys = await deriveKeys(VECTOR.key, VECTOR.salt);
    expect(await openValue(keys.records, VECTOR.field, aadField("SPACE", "REC", "title"))).toEqual({
      title: "Ünïcode ✓",
      n: [1, 2],
    });
    expect(await opensCheck(keys, VECTOR.check)).toBe(true);
    expect(await openValue(keys.reminders, VECTOR.reminder, aadReminder("SPACE", "REC"))).toEqual({
      title: "Call Ana",
      body: "Plans",
    });
  });

  it("seals any JSON value, with a new IV each time", async () => {
    const keys = await deriveKeys(generateKey(), newSalt());
    for (const value of [null, 0, "", "text", [1, "a"], { a: { b: [] } }, true]) {
      const sealed = await sealValue(keys.records, value, "here");
      expect(isSealed(sealed)).toBe(true);
      expect(await openValue(keys.records, sealed, "here")).toEqual(value);
    }
    expect(await sealValue(keys.records, "same", "here")).not.toBe(await sealValue(keys.records, "same", "here"));
  });

  it("opens only where it was sealed, with the key of its use", async () => {
    const keys = await deriveKeys(generateKey(), newSalt());
    const sealed = await sealValue(keys.records, "secret", aadField("s", "r", "title"));
    await expect(openValue(keys.records, sealed, aadField("s", "r", "icon"))).rejects.toThrow();
    await expect(openValue(keys.records, sealed, aadField("s", "other", "title"))).rejects.toThrow();
    await expect(openValue(keys.files, sealed, aadField("s", "r", "title"))).rejects.toThrow();
    const bytes = fromBase64Url(sealed.slice(5));
    bytes[bytes.length - 1]! ^= 1;
    await expect(openValue(keys.records, `enc1:${toBase64Url(bytes)}`, aadField("s", "r", "title"))).rejects.toThrow();
  });

  it("tells the account's key from another by its check", async () => {
    const salt = newSalt();
    const keys = await deriveKeys(generateKey(), salt);
    const check = await makeCheck(keys);
    expect(await opensCheck(keys, check)).toBe(true);
    expect(await opensCheck(await deriveKeys(generateKey(), salt), check)).toBe(false);
    expect(await opensCheck(keys, "enc1:nonsense")).toBe(false);
  });

  it("seals bytes, which grow by 28", async () => {
    const keys = await deriveKeys(generateKey(), newSalt());
    const bytes = crypto.getRandomValues(new Uint8Array(1000));
    const sealed = await sealBytes(keys.files, bytes, "file");
    expect(sealed.length).toBe(1028);
    expect(await openBytes(keys.files, sealed, "file")).toEqual(bytes);
  });
});

describe("records", () => {
  it.each(fixtures.cases)("seals a $type's fields but those the server reads", ({ type, set, sealed }) => {
    expect(Object.keys(set).filter((field) => isSealedField(type, field))).toEqual(sealed);
  });

  it("names the same plaintext fields as the server", () => {
    for (const [type, plain] of Object.entries(fixtures.plain)) {
      if (plain === "*") expect(isSealedField(type, "anything")).toBe(false);
      else for (const field of plain) expect(isSealedField(type, field)).toBe(false);
    }
  });

  it("opens what it sealed, and leaves alone what isn't sealed or doesn't open", async () => {
    const keys = await deriveKeys(generateKey(), newSalt());
    const set = { page: "p", kind: "paragraph", content: [{ type: "text", text: "Hi" }], deleted: false };
    const sealed = await sealFields(keys.records, "s", "b", "block", set);
    expect(sealed.page).toBe("p");
    expect(sealed.deleted).toBe(false);
    expect(isSealed(sealed.kind)).toBe(true);
    expect(isSealed(sealed.content)).toBe(true);
    expect(await openFields(keys.records, "s", "b", sealed)).toEqual(set);
    // Another record's: it doesn't open here, and stays as it came.
    expect(await openFields(keys.records, "s", "other", sealed)).toEqual(sealed);
    expect(await openFields(null, "s", "b", sealed)).toEqual(sealed);
    expect(await openFields(keys.records, "s", "b", { title: "enc1: not really" })).toEqual({
      title: "enc1: not really",
    });
  });
});
