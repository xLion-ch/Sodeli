import { describe, expect, it } from "vitest";
import { crc32, zip } from "./zip";

/** Reads an archive back by its central directory, as unzip does, checking each file's CRC. */
function unzip(archive: Uint8Array): { path: string; content: string; utf8: boolean }[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const end = archive.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const files = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const flags = view.getUint16(at + 8, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const path = decoder.decode(archive.subarray(at + 46, at + 46 + nameLength));
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
    const dataStart = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const data = archive.subarray(dataStart, dataStart + size);
    expect(crc32(data)).toBe(crc);
    files.push({ path, content: decoder.decode(data), utf8: (flags & 0x0800) !== 0 });
    at += 46 + nameLength;
  }
  return files;
}

describe("zip", () => {
  it("computes ZIP's CRC-32", () => {
    expect(crc32(new TextEncoder().encode("hello"))).toBe(0x3610a686);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("stores files in folders, with UTF-8 names, each with its CRC", () => {
    const files = [
      { path: "Recipes/Recipes.md", content: "# Recipes\n" },
      { path: "Recipes/Crème brûlée.md", content: "# Crème brûlée\n" },
      { path: "Empty.md", content: "" },
    ];

    expect(unzip(zip(files))).toEqual(files.map((file) => ({ ...file, utf8: true })));
  });
});
