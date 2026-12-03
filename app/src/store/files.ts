import { result, type StoredFile, transact } from "./db";
import { newId } from "./ids";
import { inlineImagesIn } from "./inlineImages";
import { loadServerConfig } from "./serverConfig";
import type { LocalStore } from "./store";

/**
 * Files in pages: images, attachments, video and audio. A file added on this device is kept here first, and uploaded
 * when the server can be reached (sync.ts), apart from the operation log, as versions are. A block refers to it by
 * its id, as the URL `sodeli-file:<id>`, in the space of the block's page. A file fetched from the server is kept
 * here too, so that what was seen once can be seen offline.
 */
export const FILE_URL = "sodeli-file:";

/** The URL a block holds for a file. */
export function fileUrl(id: string): string {
  return FILE_URL + id;
}

/** The file a block's URL names, or null if it names something else. */
export function fileIdOf(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith(FILE_URL)) return null;
  const id = url.slice(FILE_URL.length);
  return /^[A-Za-z0-9_-]{22}$/.test(id) ? id : null;
}

/** A file as the app uses it. */
export interface LocalFile {
  space: string;
  id: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  /** Whether it's still on this device only. */
  pending: boolean;
  /** Why the server refused it, if it did: then it stays on this device only. */
  refused: string | null;
}

/** Keeps a file added on this device, to be uploaded, and answers its id. */
export async function addFile(store: LocalStore, space: string, file: Blob, name: string): Promise<string> {
  const id = newId();
  const stored: StoredFile = {
    space,
    id,
    name: name.trim() || "file",
    type: file.type || "application/octet-stream",
    size: file.size,
    blob: file,
    addedAt: store.now(),
    upload: 1,
  };
  await transact(store.db, ["files"], "readwrite", (transaction) => {
    transaction.objectStore("files").put(stored);
  });
  store.changed();
  return id;
}

/**
 * Keeps a file from a backup on this device, with its id, which the restored blocks refer to, to be uploaded like one
 * added here.
 */
export async function restoreFile(
  store: LocalStore,
  space: string,
  id: string,
  file: { name: string; type: string; blob: Blob },
): Promise<void> {
  await transact(store.db, ["files"], "readwrite", (transaction) => {
    transaction.objectStore("files").put({
      space,
      id,
      name: file.name.trim() || "file",
      type: file.type || "application/octet-stream",
      size: file.blob.size,
      blob: file.blob,
      addedAt: store.now(),
      upload: 1,
    } satisfies StoredFile);
  });
  store.changed();
}

/** A file on this device, or undefined if it isn't here (yet). */
export async function localFile(store: LocalStore, space: string, id: string): Promise<LocalFile | undefined> {
  const stored = await transact(store.db, ["files"], "readonly", (transaction) =>
    result(transaction.objectStore("files").get([space, id]) as IDBRequest<StoredFile | undefined>),
  );
  return stored ? toFile(stored) : undefined;
}

/** Keeps a file fetched from the server on this device. One added here meanwhile stays as it is. */
export async function keepFile(
  store: LocalStore,
  space: string,
  id: string,
  file: { name: string; type: string; blob: Blob },
): Promise<void> {
  await transact(store.db, ["files"], "readwrite", async (transaction) => {
    const files = transaction.objectStore("files");
    if (await result(files.getKey([space, id]))) return;
    files.put({
      space,
      id,
      name: file.name,
      type: file.type,
      size: file.blob.size,
      blob: file.blob,
      addedAt: store.now(),
    } satisfies StoredFile);
  });
}

/** The next upload: the oldest file waiting, but those `skipped` (as "space/id"), or null when none waits. */
export async function nextFileUpload(
  store: LocalStore,
  skipped: ReadonlySet<string> = new Set(),
): Promise<LocalFile | null> {
  return transact(store.db, ["files"], "readonly", async (transaction) => {
    const index = transaction.objectStore("files").index("upload");
    const waiting = ((await result(index.getAll(1))) as StoredFile[]).filter(
      (file) => !skipped.has(`${file.space}/${file.id}`),
    );
    waiting.sort((a, b) => a.addedAt - b.addedAt);
    return waiting[0] ? toFile(waiting[0]) : null;
  });
}

/**
 * Marks a file as uploaded, or, with a reason, as refused by the server for good (too large): either way it waits no
 * longer.
 */
export async function confirmFileUploaded(
  store: LocalStore,
  space: string,
  id: string,
  refused?: string,
): Promise<void> {
  await transact(store.db, ["files"], "readwrite", async (transaction) => {
    const files = transaction.objectStore("files");
    const stored = (await result(files.get([space, id]))) as StoredFile | undefined;
    if (!stored) return;
    delete stored.upload;
    if (refused) stored.refused = refused;
    files.put(stored);
  });
  store.changed();
}

/**
 * The images of a space's pages that aren't on this device: image blocks and images in the text, pages in the trash
 * included, and the
 * pictures in databases' image cells. A device keeps them all, so that its pages look whole offline; other files only once opened.
 */
export async function missingImages(store: LocalStore, space: string): Promise<string[]> {
  const [blocks, pages, properties] = await Promise.all([
    store.list(space, "block"),
    store.list(space, "page"),
    store.list(space, "property"),
  ]);
  const imageCells = properties
    .filter((property) => property.fields.type === "image" && property.fields.deleted !== true)
    .map((property) => `v_${property.id}`);
  const ids = new Set<string>();
  for (const block of blocks) {
    const { kind, props, content, deleted } = block.fields;
    if (deleted === true) continue;
    const urls = inlineImagesIn(content).map((image) => image.url);
    if (kind === "image") urls.push((props as { url?: unknown } | undefined)?.url as string);
    for (const url of urls) {
      const id = fileIdOf(url);
      if (id !== null) ids.add(id);
    }
  }
  for (const page of pages) {
    if (page.fields.deleted === true) continue;
    for (const field of imageCells) {
      const files = page.fields[field];
      if (!Array.isArray(files)) continue;
      for (const file of files) {
        const id = fileIdOf((file as { url?: unknown } | null)?.url);
        if (id !== null) ids.add(id);
      }
    }
  }
  if (ids.size === 0) return [];
  const here = await transact(store.db, ["files"], "readonly", (transaction) =>
    Promise.all([...ids].map((id) => result(transaction.objectStore("files").getKey([space, id])))),
  );
  return [...ids].filter((_id, index) => here[index] === undefined);
}

/** Why a file can't be added: larger than the server takes (`limit`), or more than there's room for (`room`). */
export type FileProblem =
  { kind: "too-large"; name: string; limit: number } | { kind: "no-room"; name: string; room: number };

/**
 * Whether the server would take a file of this size, as far as this device knows: by the largest file and the room
 * it named as the sync last pulled, less what waits here to be uploaded. Null if it would.
 */
export async function fileProblem(store: LocalStore, name: string, size: number): Promise<FileProblem | null> {
  const { maxFileBytes, room } = (await loadServerConfig(store)).files;
  if (maxFileBytes !== null && size > maxFileBytes) return { kind: "too-large", name, limit: maxFileBytes };
  if (room === null) return null;
  const waiting = await transact(store.db, ["files"], "readonly", (transaction) =>
    result(transaction.objectStore("files").index("upload").getAll(1) as IDBRequest<StoredFile[]>),
  );
  const left = Math.max(0, room - waiting.reduce((sum, file) => sum + file.size, 0));
  return size > left ? { kind: "no-room", name, room: left } : null;
}

/** How many files wait to be uploaded. */
export function pendingFiles(store: LocalStore): Promise<number> {
  return transact(store.db, ["files"], "readonly", (transaction) =>
    result(transaction.objectStore("files").index("upload").count()),
  );
}

function toFile(stored: StoredFile): LocalFile {
  return {
    space: stored.space,
    id: stored.id,
    name: stored.name,
    type: stored.type,
    size: stored.size,
    blob: stored.blob,
    pending: stored.upload === 1,
    refused: stored.refused ?? null,
  };
}
