import type { Space, WireChange } from "../api/client";
import { ApiError, OfflineError } from "../api/client";
import type { OutboxEntry } from "./db";
import { confirmFileUploaded, keepFile, missingImages, nextFileUpload } from "./files";
import { keepServerConfig, loadServerConfig } from "./serverConfig";
import type { LocalStore } from "./store";
import { confirmUploaded, discardUploads, nextUpload } from "./versions";

/** The server's half of the sync (api/client.ts in the app, a fake in the tests). */
export interface SyncServer {
  /** The server's config.php, as it tells the app (serverConfig.ts). */
  config(): Promise<unknown>;
  spaces(): Promise<{ spaces: Space[] }>;
  push(space: string, changes: WireChange[]): Promise<{ stored: number; now: number }>;
  pull(space: string, after: number): Promise<{ changes: WireChange[]; cursor: number; more: boolean; now: number }>;
  records(space: string, after: string | null): Promise<RecordsPage>;
  pushVersions(
    space: string,
    versions: { id: string; page: string; madeAt: number; snapshot: unknown }[],
  ): Promise<{ stored: number }>;
  uploadFile(space: string, id: string, file: { name: string; type: string; blob: Blob }): Promise<{ stored: boolean }>;
  downloadFile(space: string, id: string): Promise<{ blob: Blob; type: string; name: string }>;
}

export interface RecordsPage {
  records: { id: string; type: string; fields: Record<string, unknown>; stamps: Record<string, string> }[];
  /** The id to go on after, null after the last page. */
  next: string | null;
  /** On the first page: the space's latest change, to pull the changes after. */
  cursor?: number;
  now: number;
}

/** At most this many changes per push, as the server takes (Changes::PAGE). */
export const PUSH_LIMIT = 500;
/** At most this many versions per upload, as the server takes (Versions::PAGE). */
export const VERSIONS_LIMIT = 20;

/**
 * Pushes the outbox: the oldest changes first, a space at a time, until it's empty. A change leaves the outbox only
 * once the server confirmed it, so an interrupted push sends it again, which the server takes only once. Changes the
 * server refuses for good are taken back (refused()): then `refused`, and their space needs a pull to start over.
 * Throws when the server can't be reached or fails, with the rest still waiting.
 */
export async function push(
  store: LocalStore,
  server: SyncServer,
  now: () => number = Date.now,
): Promise<{ pushed: number; refused: boolean }> {
  let pushed = 0;
  let wasRefused = false;
  for (;;) {
    const next = await store.nextPush(PUSH_LIMIT);
    if (!next) return { pushed, refused: wasRefused };
    const sent = now();
    let serverNow;
    try {
      ({ now: serverNow } = await server.push(next.space, next.entries.map(toWire)));
    } catch (error) {
      if (!(await refused(store, next.space, error))) throw error;
      wasRefused = true;
      continue;
    }
    await store.setServerTime(serverNow, Math.round((sent + now()) / 2));
    await store.confirm(next.entries.map((entry) => entry.seq!));
    pushed += next.entries.length;
  }
}

/**
 * Takes back what the server refused for good, and answers whether it did: all the space's changes when this
 * account only reads it now (403 "read-only", or "out-of-scope" for a link's beyond its pages), and its changes to the space's name when only owners may rename it
 * (403 "not-owner"). The space starts over from the server's records with the next pull. A space the account isn't a
 * member of any more (404) is forgotten here, as it is when the server stops listing it.
 */
async function refused(store: LocalStore, space: string, error: unknown): Promise<boolean> {
  if (gone(error)) {
    await store.forgetSpace(space);
    return true;
  }
  if (!(error instanceof ApiError && error.status === 403)) return false;
  // An editable link's changes beyond its pages (a page moved out of them, say): refused like a reader's.
  if (error.code === "read-only" || error.code === "out-of-scope") {
    await store.refuse(space, () => true);
    await discardUploads(store, space);
    return true;
  }
  if (error.code === "not-owner") {
    await store.refuse(space, (entry) => entry.type === "space");
    return true;
  }
  return false;
}

/**
 * Uploads the pages' versions made here, the oldest first, a space at a time: after the changes, so that their spaces
 * exist on the server. A version stays waiting until the server confirmed it, and the server takes each once.
 */
export async function pushVersions(store: LocalStore, server: SyncServer): Promise<number> {
  let pushed = 0;
  for (;;) {
    const next = await nextUpload(store, VERSIONS_LIMIT);
    if (!next) return pushed;
    try {
      await server.pushVersions(
        next.space,
        next.versions.map(({ id, page, madeAt, snapshot }) => ({ id, page, madeAt, snapshot })),
      );
    } catch (error) {
      if (gone(error)) {
        await store.forgetSpace(next.space);
        continue;
      }
      // Made of edits the server refused, as this account only reads the space now.
      if (!(error instanceof ApiError && error.status === 403)) throw error;
      await discardUploads(store, next.space);
      continue;
    }
    await confirmUploaded(
      store,
      next.space,
      next.versions.map((version) => version.id),
    );
    pushed += next.versions.length;
  }
}

/**
 * Uploads the files added here, the oldest first, one at a time: after the changes, so that their spaces exist on the
 * server. A file waits until the server confirmed it, and the server takes each once. One the server refuses as too
 * large waits no longer, and stays on this device only. When the server has no room left (its account's total or its
 * own), as it said as the sync last pulled or says now, the files wait here for a later sync: `noRoom` counts them.
 */
export async function pushFiles(store: LocalStore, server: SyncServer): Promise<{ uploaded: number; noRoom: number }> {
  let uploaded = 0;
  let room = (await loadServerConfig(store)).files.room ?? Infinity;
  const skipped = new Set<string>();
  for (;;) {
    const next = await nextFileUpload(store, skipped);
    if (!next) return { uploaded, noRoom: skipped.size };
    if (next.size > room) {
      skipped.add(`${next.space}/${next.id}`);
      continue;
    }
    try {
      await server.uploadFile(next.space, next.id, next);
    } catch (error) {
      if (gone(error)) {
        // The space isn't the account's any more, which the pull sees, and forgets it.
        await confirmFileUploaded(store, next.space, next.id, "not-found");
        continue;
      }
      if (error instanceof ApiError && error.status === 403) {
        // This account only reads the space now: the file stays on this device only.
        await confirmFileUploaded(store, next.space, next.id, "read-only");
        continue;
      }
      if (!(error instanceof ApiError && error.status === 413)) throw error;
      if (error.code === "no-room") {
        // Nothing more fits: the others wait too, without being sent in vain.
        room = 0;
        skipped.add(`${next.space}/${next.id}`);
        continue;
      }
      await confirmFileUploaded(store, next.space, next.id, "too-large");
      continue;
    }
    await confirmFileUploaded(store, next.space, next.id);
    room -= next.size;
    uploaded++;
  }
}

/**
 * Fetches the images of every space's pages that aren't on this device yet, and keeps them, so that pages look whole
 * offline. Answers how many it fetched, and how many it couldn't (not uploaded yet by their devices, or the server
 * failed), which a later run asks for again. Throws when the server can't be reached, keeping what it fetched.
 */
export async function fetchImages(
  store: LocalStore,
  server: SyncServer,
): Promise<{ fetched: number; missing: number }> {
  let fetched = 0;
  let missing = 0;
  for (const space of await store.spaces()) {
    for (const id of await missingImages(store, space.id)) {
      let file;
      try {
        file = await server.downloadFile(space.id, id);
      } catch (error) {
        // Not uploaded yet, or the server failed on it: asked for again next time.
        if (error instanceof OfflineError) throw error;
        missing++;
        continue;
      }
      await keepFile(store, space.id, id, file);
      fetched++;
    }
  }
  return { fetched, missing };
}

/**
 * Pulls what other devices pushed: the server's config and the account's spaces first, which may have new ones, then each space's changes
 * after its cursor, page by page, each page applied with its cursor in one transaction. A space this device never
 * pulled starts from its records as they are now, instead of every change they ever had. A space made here and not
 * pushed yet isn't on the server: it has nothing to pull.
 */
export async function pull(store: LocalStore, server: SyncServer, now: () => number = Date.now): Promise<number> {
  await keepServerConfig(store, await server.config());
  await store.updateSpaces((await server.spaces()).spaces);
  let pulled = 0;
  for (const space of await store.spaces()) {
    let cursor = space.cursor;
    if (cursor === null) {
      const start = await startFromRecords(store, server, space.id);
      if (start === null) continue;
      pulled += start.records;
      cursor = start.cursor;
    }
    for (;;) {
      let page;
      const sent = now();
      try {
        page = await server.pull(space.id, cursor);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) break;
        throw error;
      }
      await store.setServerTime(page.now, Math.round((sent + now()) / 2));
      await store.applyPulled(space.id, page.changes, page.cursor);
      pulled += page.changes.length;
      cursor = page.cursor;
      if (!page.more) break;
    }
  }
  return pulled;
}

/**
 * A space's records as they are now, page by page, then its cursor, which the first page named: the changes after it
 * come next. Interrupted, the space has no cursor yet, and starts over, which merges to the same. Null when the
 * server doesn't have the space (yet).
 */
async function startFromRecords(
  store: LocalStore,
  server: SyncServer,
  space: string,
): Promise<{ cursor: number; records: number } | null> {
  let after: string | null = null;
  let cursor: number | null = null;
  let records = 0;
  for (;;) {
    let page: RecordsPage;
    try {
      page = await server.records(space, after);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
    cursor ??= page.cursor ?? 0;
    await store.applyRecords(space, page.records);
    records += page.records.length;
    if (page.next === null) break;
    after = page.next;
  }
  await store.applyPulled(space, [], cursor);
  // Changes made here and not pushed yet, such as after the space started over (LocalStore.refuse()).
  await store.reapplyOutbox(space);
  return { cursor, records };
}

/** Whether the server says the space isn't the account's, or isn't there: it left, or was taken out. */
function gone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === "not-found";
}

function toWire({ id, record, type, set, hlc }: OutboxEntry): WireChange {
  return { id, record, type, set, hlc };
}
