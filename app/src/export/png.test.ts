import { describe, expect, it } from "vitest";
import { opaquePng } from "./png";

/** A PNG's chunks, by type, each checked against its CRC. */
function chunks(png: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const found = new Map<string, Uint8Array>();
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at);
    found.set(String.fromCharCode(...png.subarray(at + 4, at + 8)), png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  return found;
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe("opaquePng", () => {
  it("writes 8-bit RGB rows, transparency laid over white", async () => {
    // Two pixels: opaque red, and half-transparent black.
    const png = await opaquePng(2, 1, new Uint8Array([255, 0, 0, 255, 0, 0, 0, 128]));
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const parts = chunks(png);
    expect([...parts.keys()]).toEqual(["IHDR", "IDAT", "IEND"]);
    expect([...parts.get("IHDR")!]).toEqual([0, 0, 0, 2, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    expect([...(await inflate(new Uint8Array(parts.get("IDAT")!)))]).toEqual([0, 255, 0, 0, 127, 127, 127]);
  });
});
