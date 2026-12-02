import { fromBase64Url, fromUtf8, toBase64Url, utf8 } from "./bytes";
import {
  aadFile,
  aadFileName,
  aadVersion,
  isSealed,
  type Keys,
  openBytes,
  openValue,
  SEALED,
  sealBytes,
  sealValue,
} from "./cipher";

/**
 * Files and versions of an encrypted space. A file is sealed whole before it's uploaded, as
 * application/octet-stream, with its name and type sealed together as its name, which the server keeps as it does any
 * name; a download whose name is sealed is opened as it arrives. A version's snapshot is sealed whole too, beside the
 * ids of the files it uses, which the file trash reads: {enc, files}.
 */

const OCTET_STREAM = "application/octet-stream";
/**
 * The server keeps names of up to 255 characters: a sealed one stays below with a name of this many bytes of UTF-8,
 * and a type of this many characters (longer ones, which no common type is, go as octet-stream).
 */
const NAME_BYTES = 60;
const TYPE_MAX = 80;

export interface FileBody {
  name: string;
  type: string;
  blob: Blob;
}

export async function sealFile(keys: Keys, space: string, id: string, file: FileBody): Promise<FileBody> {
  const bytes = new Uint8Array(await file.blob.arrayBuffer());
  const sealed = await sealBytes(keys.files, bytes, aadFile(space, id));
  return {
    name: await sealValue(
      keys.files,
      { n: shorten(file.name), t: file.type.length <= TYPE_MAX ? file.type : OCTET_STREAM },
      aadFileName(space, id),
    ),
    type: OCTET_STREAM,
    blob: new Blob([sealed], { type: OCTET_STREAM }),
  };
}

/**
 * A downloaded file as it was: opened when its name says it's sealed. Without the keys, or with others, it stays as
 * it came, which shows as a file that can't be read.
 */
export async function openFile(keys: Keys | null, space: string, id: string, file: FileBody): Promise<FileBody> {
  if (keys === null || !isSealed(file.name)) return file;
  try {
    const { n, t } = (await openValue(keys.files, file.name, aadFileName(space, id))) as { n?: unknown; t?: unknown };
    const bytes = await openBytes(keys.files, new Uint8Array(await file.blob.arrayBuffer()), aadFile(space, id));
    const type = typeof t === "string" && t !== "" ? t : OCTET_STREAM;
    return { name: typeof n === "string" && n !== "" ? n : "file", type, blob: new Blob([bytes], { type }) };
  } catch {
    return file;
  }
}

/** Whether a stored snapshot is sealed: {enc, files}. */
export function isSealedSnapshot(snapshot: unknown): snapshot is { enc: string; files: string[] } {
  return typeof snapshot === "object" && snapshot !== null && isSealed((snapshot as { enc?: unknown }).enc);
}

export async function sealSnapshot(
  keys: Keys,
  space: string,
  version: string,
  page: string,
  snapshot: unknown,
  files: string[],
): Promise<{ enc: string; files: string[] }> {
  const sealed = await sealBytes(keys.versions, utf8(JSON.stringify(snapshot)), aadVersion(space, version, page));
  return { enc: SEALED + toBase64Url(sealed), files };
}

/** A snapshot as it was: opened when it's sealed. Null when it's sealed and doesn't open here. */
export async function openSnapshot(
  keys: Keys | null,
  space: string,
  version: string,
  page: string,
  snapshot: unknown,
): Promise<unknown> {
  if (!isSealedSnapshot(snapshot)) return snapshot;
  if (keys === null) return null;
  try {
    const bytes = await openBytes(
      keys.versions,
      fromBase64Url(snapshot.enc.slice(SEALED.length)),
      aadVersion(space, version, page),
    );
    return JSON.parse(fromUtf8(bytes)) as unknown;
  } catch {
    return null;
  }
}

/** A name cut to NAME_BYTES of UTF-8, its extension kept. */
function shorten(name: string): string {
  if (utf8(name).length <= NAME_BYTES) return name;
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "";
  let base = [...name.slice(0, name.length - extension.length)];
  while (base.length > 0 && utf8(base.join("") + "…" + extension).length > NAME_BYTES) base = base.slice(0, -1);
  return base.join("") + "…" + extension;
}
