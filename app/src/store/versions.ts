import type { WireVersion } from "../api/client";
import { diff, type EditorBlock, loadBlocks, toDocument } from "./blocks";
import { cellField, cellsOf } from "./databases";
import { result, type StoredVersion, transact } from "./db";
import { newId } from "./ids";
import { getPage } from "./pages";
import type { LocalStore } from "./store";

/**
 * Pages' versions on the device. A version is a snapshot of a page as it was: its title, icon, cover and blocks, and a
 * database row's cells too (databases.ts). The
 * device that edits a page makes them (versioner.ts), keeps them here, and uploads them (sync.ts); the server keeps
 * them with who made them and on which device, and prunes old ones. What the server lists is kept here as it's seen,
 * and a version's snapshot once it's fetched, so that what was looked at once can be looked at offline.
 */
export interface Snapshot {
  title: string;
  icon: string | null;
  cover: string | null;
  blocks: EditorBlock[];
  /** A database row's cells, by property id, those with a value only; absent for a page that has none. */
  cells?: Record<string, unknown>;
  /** Present, and true, for a page that numbers its headings (Page's numberHeadings). */
  numberHeadings?: true;
}

export interface Version {
  space: string;
  id: string;
  page: string;
  madeAt: number;
  /** Null while it's this device's and not uploaded yet: the server names who made it. */
  author: string | null;
  device: string | null;
  /** Whether it's still on this device only. */
  pending: boolean;
  snapshot: Snapshot | null;
}

/** The page as it is now, or null if there's no such page here. */
export async function snapshotOf(store: LocalStore, space: string, page: string): Promise<Snapshot | null> {
  const found = await getPage(store, space, page);
  if (!found) return null;
  const snapshot: Snapshot = {
    title: found.title,
    icon: found.icon,
    cover: found.cover,
    blocks: toDocument(await loadBlocks(store, space, page)),
  };
  if (found.numberHeadings) snapshot.numberHeadings = true;
  const cells = cellsOf((await store.get(space, page))!);
  for (const [property, value] of Object.entries(cells)) if (value === null) delete cells[property];
  if (Object.keys(cells).length > 0) snapshot.cells = cells;
  return snapshot;
}

/**
 * Makes a version of the page as it is now, to be uploaded. None if the page isn't here, or if it's the same as the
 * page's latest version on this device: nothing changed since.
 */
export async function makeVersion(store: LocalStore, space: string, page: string): Promise<Version | null> {
  const snapshot = await snapshotOf(store, space, page);
  if (!snapshot) return null;
  const latest = (await localVersions(store, space, page)).find((version) => version.snapshot !== null);
  if (latest && JSON.stringify(latest.snapshot) === JSON.stringify(snapshot)) return null;
  const version: StoredVersion = {
    space,
    id: newId(),
    page,
    madeAt: store.now(),
    author: null,
    device: null,
    snapshot,
    upload: 1,
  };
  await transact(store.db, ["versions"], "readwrite", (transaction) => {
    transaction.objectStore("versions").put(version);
  });
  store.changed();
  return toVersion(version);
}

/** The page's versions on this device, the newest first. */
export async function localVersions(store: LocalStore, space: string, page: string): Promise<Version[]> {
  const stored = await transact(store.db, ["versions"], "readonly", (transaction) =>
    result(
      transaction.objectStore("versions").index("space_page").getAll([space, page]) as IDBRequest<StoredVersion[]>,
    ),
  );
  return stored.map(toVersion).sort((a, b) => b.madeAt - a.madeAt || (a.id < b.id ? 1 : -1));
}

/** One version on this device, with its snapshot if it was fetched. */
export async function localVersion(store: LocalStore, space: string, id: string): Promise<Version | undefined> {
  const stored = await transact(store.db, ["versions"], "readonly", (transaction) =>
    result(transaction.objectStore("versions").get([space, id]) as IDBRequest<StoredVersion | undefined>),
  );
  return stored ? toVersion(stored) : undefined;
}

/**
 * The next upload: the oldest versions waiting, at most `limit`, all of one space, but those of the spaces `skipped`.
 * Null when none wait.
 */
export async function nextUpload(
  store: LocalStore,
  limit: number,
  skipped: ReadonlySet<string> = new Set(),
): Promise<{ space: string; versions: Version[] } | null> {
  const waiting = (
    await transact(store.db, ["versions"], "readonly", (transaction) =>
      result(transaction.objectStore("versions").index("upload").getAll(1) as IDBRequest<StoredVersion[]>),
    )
  ).filter((version) => !skipped.has(version.space));
  if (waiting.length === 0) return null;
  waiting.sort((a, b) => a.madeAt - b.madeAt);
  const space = waiting[0]!.space;
  return {
    space,
    versions: waiting
      .filter((version) => version.space === space)
      .slice(0, limit)
      .map(toVersion),
  };
}

/** Marks versions as uploaded: the server has them. */
export async function confirmUploaded(store: LocalStore, space: string, ids: string[]): Promise<void> {
  await transact(store.db, ["versions"], "readwrite", async (transaction) => {
    const versions = transaction.objectStore("versions");
    for (const id of ids) {
      const stored = (await result(versions.get([space, id]))) as StoredVersion | undefined;
      if (!stored) continue;
      delete stored.upload;
      versions.put(stored);
    }
  });
}

/** The space's versions on this device whose snapshots are here: made here, or fetched and kept. */
export async function versionsWithSnapshots(store: LocalStore, space: string): Promise<Version[]> {
  const stored = await transact(store.db, ["versions"], "readonly", (transaction) =>
    result(
      transaction.objectStore("versions").getAll(IDBKeyRange.bound([space], [space, []])) as IDBRequest<
        StoredVersion[]
      >,
    ),
  );
  return stored.filter((version) => version.snapshot !== null && version.snapshot !== undefined).map(toVersion);
}

/** Keeps versions from a backup on this device, to be uploaded like those made here. */
export async function restoreVersions(
  store: LocalStore,
  space: string,
  versions: { id: string; page: string; madeAt: number; snapshot: unknown }[],
): Promise<void> {
  await transact(store.db, ["versions"], "readwrite", (transaction) => {
    const stored = transaction.objectStore("versions");
    for (const { id, page, madeAt, snapshot } of versions) {
      stored.put({ space, id, page, madeAt, author: null, device: null, snapshot, upload: 1 } satisfies StoredVersion);
    }
  });
}

/** Forgets the space's versions waiting to be uploaded, which the server refused: made of edits it refused too. */
export async function discardUploads(store: LocalStore, space: string): Promise<void> {
  await transact(store.db, ["versions"], "readwrite", async (transaction) => {
    const versions = transaction.objectStore("versions");
    for (const version of (await result(versions.index("upload").getAll(1))) as StoredVersion[]) {
      if (version.space === space) versions.delete([space, version.id]);
    }
  });
}

/**
 * Takes in the server's list of a page's versions: their authors and devices, and new ones, whose snapshots come when
 * they're opened. Versions the server no longer lists were pruned there, and go here too, unless they still wait to be
 * uploaded.
 */
/** Forgets this device's versions of pages deleted for good, those waiting to be uploaded too. */
export async function forgetVersions(store: LocalStore, space: string, pages: string[]): Promise<void> {
  await transact(store.db, ["versions"], "readwrite", async (transaction) => {
    const versions = transaction.objectStore("versions");
    for (const page of pages) {
      const keys = await result(versions.index("space_page").getAllKeys([space, page]));
      for (const key of keys) versions.delete(key);
    }
  });
}

export async function keepListed(store: LocalStore, space: string, page: string, listed: WireVersion[]): Promise<void> {
  await transact(store.db, ["versions"], "readwrite", async (transaction) => {
    const versions = transaction.objectStore("versions");
    const here = (await result(versions.index("space_page").getAll([space, page]))) as StoredVersion[];
    const byId = new Map(here.map((version) => [version.id, version]));
    const ids = new Set(listed.map((version) => version.id));
    for (const { id, madeAt, author, device } of listed) {
      const known = byId.get(id);
      const next: StoredVersion = { space, id, page, madeAt, author, device, snapshot: known?.snapshot ?? null };
      versions.put(next);
    }
    for (const version of here) {
      if (!ids.has(version.id) && version.upload !== 1) versions.delete([space, version.id]);
    }
  });
  store.changed();
}

/** Keeps a version's snapshot, fetched from the server, on the device. */
export async function keepSnapshot(store: LocalStore, space: string, id: string, snapshot: Snapshot): Promise<void> {
  await transact(store.db, ["versions"], "readwrite", async (transaction) => {
    const versions = transaction.objectStore("versions");
    const stored = (await result(versions.get([space, id]))) as StoredVersion | undefined;
    if (stored) versions.put({ ...stored, snapshot });
  });
}

function toVersion(stored: StoredVersion): Version {
  return {
    space: stored.space,
    id: stored.id,
    page: stored.page,
    madeAt: stored.madeAt,
    author: stored.author,
    device: stored.device,
    pending: stored.upload === 1,
    snapshot: (stored.snapshot as Snapshot | null) ?? null,
  };
}

/**
 * Brings a page back to a version, as changes on top of it as it is now: they sync like any edit, and the page as it
 * was just before becomes a version first, so that restoring can itself be undone. Blocks deleted since come back with
 * their ids, and blocks added since are deleted.
 */
export async function restoreVersion(
  store: LocalStore,
  space: string,
  page: string,
  snapshot: Snapshot,
): Promise<void> {
  await makeVersion(store, space, page);
  const { writes } = diff(page, await loadBlocks(store, space, page), snapshot.blocks);
  // A row's cells as they were: those set since are emptied.
  const cells: Record<string, unknown> = {};
  const record = await store.get(space, page);
  for (const property of Object.keys(record ? cellsOf(record) : {})) cells[cellField(property)] = null;
  for (const [property, value] of Object.entries(snapshot.cells ?? {})) cells[cellField(property)] = value;
  await store.writeMany(space, [
    {
      record: page,
      type: "page",
      set: {
        title: snapshot.title,
        icon: snapshot.icon,
        cover: snapshot.cover,
        numberHeadings: snapshot.numberHeadings === true,
        ...cells,
      },
    },
    ...writes.map((write) => ({ ...write, type: "block" })),
  ]);
}
