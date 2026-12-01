/**
 * The files in a ZIP, by their paths: stored or deflated, as every ZIP tool writes them, inflated by the platform's
 * DecompressionStream rather than a library. Folders, and the extras macOS adds (__MACOSX, ._files), are left out.
 */
export async function unzip(archive: Uint8Array): Promise<{ path: string; data: Uint8Array }[]> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const end = findEnd(view);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files: { path: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("Not a ZIP file");
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    const nameBytes = archive.subarray(at + 46, at + 46 + nameLength);
    // Bit 11: UTF-8. Without it, old tools wrote their code page, of which ASCII is the same.
    const path = new TextDecoder(flags & 0x0800 ? "utf-8" : "latin1").decode(nameBytes);
    at += 46 + nameLength + extraLength + commentLength;

    if (path.endsWith("/") || path.startsWith("__MACOSX/") || /(^|\/)\._/.test(path)) continue;
    if (size === 0xffffffff) throw new Error("ZIP64 isn't supported");
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const raw = archive.subarray(start, start + size);
    if (method === 0) files.push({ path, data: raw.slice() });
    else if (method === 8) files.push({ path, data: await inflate(raw) });
    else throw new Error(`Compression method ${method} isn't supported`);
  }
  return files;
}

/** The end of the central directory, which a comment of up to 64 KB may follow. */
function findEnd(view: DataView): number {
  for (let at = view.byteLength - 22; at >= Math.max(0, view.byteLength - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === 0x06054b50) return at;
  }
  throw new Error("Not a ZIP file");
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
