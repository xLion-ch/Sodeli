import type { EncryptionState, Space, WireChange } from "../api/client";
import { ApiError, OfflineError } from "../api/client";
import type { Keys } from "../crypto/cipher";
import { openFile, sealFile, sealSnapshot } from "../crypto/files";
import { keepAccountEncryption, loadKeys, toAccountEncryption } from "../crypto/keyStore";
import { openFields } from "../crypto/records";
import { KeyMissing, Sealer } from "../crypto/sealer";
import type { StoredSpace } from "./db";
import { confirmFileUploaded, fileIdOf, keepFile, missingImages, nextFileUpload } from "./files";
import { keepServerConfig, loadServerConfig } from "./serverConfig";
import type { LocalStore } from "./store";
import { confirmUploaded, discardUploads, nextUpload } from "./versions";

/** The server's half of the sync (api/client.ts in the app, a fake in the tests). */
export interface SyncServer {
  /** The server's config.php, as it tells the app (serverConfig.ts). */
  config(): Promise<unknown>;
  /** The account's spaces, and its encryption, which a link's server has none of. */
  spaces(): Promise<{ spaces: Space[]; encryption?: EncryptionState }>;
  push(space: string, changes: WireChange[]): Promise<{ stored: number; now: number }>;
  /** `reset` when the server compacted the changes after `after` away: the space starts over from its records. */
  pull(
    space: string,
    after: number,
  ): Promise<{ changes: WireChange[]; cursor: number; more: boolean; now: number; reset?: boolean }>;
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
/**
 * At most this many JSON keys per push: web hosts' ModSecurity refuses a body with more than 1000 (SecArgumentsLimit's
 * default), before the server sees it. Counted by jsonKeys(), which counts at least as many as ModSecurity does.
 */
export const PUSH_KEYS = 1000;
/** At most this many versions per upload, as the server takes (Versions::PAGE). */
export const VERSIONS_LIMIT = 20;

/**
 * Pushes the outbox: the oldest changes first, a space at a time, until it's empty. A change leaves the outbox only
 * once the server confirmed it, so an interrupted push sends it again, which the server takes only once. Changes the
 * server refuses for good are taken back (refused()): then `refused`, and their space needs a pull to start over.
 *
 * An encrypted space's changes go sealed (crypto/sealer.ts). Without the key on this device they wait: `locked`
 * counts those spaces. When the server says the space is encrypted (or its page shared) unlike this device thought
 * ("key-required", "encrypted"), the device takes in the spaces and the space's changes, and tries once more; when it
 * says their stamps are too far ahead of its time ("stamp-ahead"), the device learns its time and stamps them again.
 * Throws when the server can't be reached or fails, with the rest still waiting.
 */
export async function push(
  store: LocalStore,
  server: SyncServer,
  now: () => number = store.now,
): Promise<{ pushed: number; refused: boolean; locked: number }> {
  let pushed = 0;
  let wasRefused = false;
  const locked = new Set<string>();
  const retried = new Set<string>();
  let keys = await loadKeys(store);
  for (;;) {
    const next = await store.nextPush(PUSH_LIMIT, locked);
    if (!next) return { pushed, refused: wasRefused, locked: locked.size };
    const space = await spaceOf(store, next.space);
    const sealer = new Sealer(store, keys);
    // The changes that fit PUSH_KEYS, the first one always: the rest go with the next push.
    const wire: WireChange[] = [];
    let size = 1; // {changes: [...]}
    try {
      for (const entry of next.entries) {
        const change = await sealer.toWire(space, entry);
        const count = 1 + jsonKeys(change); // its place in the array, and its keys
        if (wire.length > 0 && size + count > PUSH_KEYS) break;
        wire.push(change);
        size += count;
      }
    } catch (error) {
      if (!(error instanceof KeyMissing)) throw error;
      locked.add(next.space);
      continue;
    }
    const entries = next.entries.slice(0, wire.length);
    const sent = now();
    let serverNow;
    try {
      ({ now: serverNow } = await server.push(next.space, wire));
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        (error.code === "key-required" || error.code === "encrypted")
      ) {
        // Encrypted, or shared, unlike this device knew: once more, with what the server says now.
        if (retried.has(next.space)) {
          locked.add(next.space);
          continue;
        }
        retried.add(next.space);
        await takeSpaces(store, server);
        await pullSpace(store, server, next.space, now);
        keys = await loadKeys(store);
        continue;
      }
      if (error instanceof ApiError && error.status === 409 && error.code === "stamp-ahead") {
        // Stamped while this device's clock was far ahead: with the server's time, stamped again.
        if (retried.has(next.space) || error.now === null) throw error;
        retried.add(next.space);
        await store.setServerTime(error.now, Math.round((sent + now()) / 2));
        if ((await store.restamp(next.space)) === 0) throw error;
        continue;
      }
      if (!(await refused(store, next.space, error))) throw error;
      wasRefused = true;
      continue;
    }
    await store.setServerTime(serverNow, Math.round((sent + now()) / 2));
    await store.confirm(entries.map((entry) => entry.seq!));
    pushed += entries.length;
  }
}

/**
 * The keys of a JSON value: an object's keys and an array's items, all the way down. At least what ModSecurity counts,
 * which counts a value's keys, or its scalars.
 */
export function jsonKeys(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + 1 + jsonKeys(item), 0);
  if (value === null || typeof value !== "object") return 0;
  return Object.values(value).reduce((sum: number, item) => sum + 1 + jsonKeys(item), 0);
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
  const keys = await loadKeys(store);
  const locked = new Set<string>();
  for (;;) {
    const next = await nextUpload(store, VERSIONS_LIMIT, locked);
    if (!next) return pushed;
    let versions;
    try {
      versions = await sealVersions(store, keys, await spaceOf(store, next.space), next.versions);
    } catch (error) {
      if (!(error instanceof KeyMissing)) throw error;
      locked.add(next.space);
      continue;
    }
    try {
      await server.pushVersions(next.space, versions);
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
  let noRoom = 0;
  const keys = await loadKeys(store);
  for (;;) {
    const next = await nextFileUpload(store, skipped);
    if (!next) return { uploaded, noRoom };
    if (next.size > room) {
      skipped.add(`${next.space}/${next.id}`);
      noRoom++;
      continue;
    }
    // An encrypted space's goes sealed, unless a plain page uses it; without the key here, it waits.
    let body = { name: next.name, type: next.type, blob: next.blob };
    const sealer = new Sealer(store, keys);
    if (!(await sealer.isPlainFile(await spaceOf(store, next.space), next.id))) {
      if (keys === null) {
        skipped.add(`${next.space}/${next.id}`);
        continue;
      }
      body = await sealFile(keys, next.space, next.id, body);
    }
    try {
      await server.uploadFile(next.space, next.id, body);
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
        noRoom++;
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
  const keys = await loadKeys(store);
  for (const space of await store.spaces()) {
    for (const id of await missingImages(store, space.id)) {
      let file;
      try {
        file = await openFile(keys, space.id, id, await server.downloadFile(space.id, id));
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
 * Pulls what other devices pushed: the server's config and the account's spaces first, which may have new ones, and
 * its encryption, then each space's changes after its cursor (pullSpace()). An encrypted space waits while this
 * device has no key: it couldn't read it.
 */
export async function pull(store: LocalStore, server: SyncServer, now: () => number = store.now): Promise<number> {
  await keepServerConfig(store, await server.config());
  await takeSpaces(store, server);
  const keys = await loadKeys(store);
  let pulled = 0;
  for (const space of await store.spaces()) {
    if (space.encrypted === true && keys === null) continue;
    pulled += await pullSpace(store, server, space.id, now);
  }
  return pulled;
}

/** Whether a space of this device's waits for the key: it's encrypted, and the key isn't here. */
export async function lockedSpaces(store: LocalStore): Promise<string[]> {
  if ((await loadKeys(store)) !== null) return [];
  return (await store.spaces()).filter((space) => space.encrypted === true).map((space) => space.id);
}

/** Takes in the server's list of the account's spaces, and its encryption. */
async function takeSpaces(store: LocalStore, server: SyncServer): Promise<void> {
  const { spaces, encryption } = await server.spaces();
  if (encryption !== undefined) await keepAccountEncryption(store, toAccountEncryption(encryption));
  await store.updateSpaces(spaces);
}

/**
 * A space's changes after its cursor, page by page, each page applied with its cursor in one transaction, sealed
 * fields opened. A space this device never pulled starts from its records as they are now, instead of every change
 * they ever had, as does one whose changes the server compacted (`reset`). A space made here and not pushed yet isn't
 * on the server: it has nothing to pull.
 */
async function pullSpace(store: LocalStore, server: SyncServer, id: string, now: () => number): Promise<number> {
  const keys = await loadKeys(store);
  let pulled = 0;
  let cursor = (await spaceOf(store, id)).cursor;
  for (let restarts = 0; ;) {
    if (cursor === null) {
      const start = await startFromRecords(store, server, id, keys, now);
      if (start === null) return pulled;
      pulled += start.records;
      cursor = start.cursor;
    }
    let page;
    const sent = now();
    try {
      page = await server.pull(id, cursor);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return pulled;
      throw error;
    }
    if (page.reset === true) {
      // Once: a server that keeps saying so would otherwise keep this device busy.
      if (restarts++ > 0) return pulled;
      await store.restart(id);
      cursor = null;
      continue;
    }
    await store.setServerTime(page.now, Math.round((sent + now()) / 2));
    const changes = await Promise.all(
      page.changes.map(async (change) => ({
        ...change,
        set: await openFields(keys?.records ?? null, id, change.record, change.set),
      })),
    );
    await store.applyPulled(id, changes, page.cursor);
    pulled += page.changes.length;
    cursor = page.cursor;
    if (!page.more) return pulled;
  }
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
  keys: Keys | null,
  now: () => number,
): Promise<{ cursor: number; records: number } | null> {
  let after: string | null = null;
  let cursor: number | null = null;
  let records = 0;
  for (;;) {
    let page: RecordsPage;
    const sent = now();
    try {
      page = await server.records(space, after);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
    // The server's time first, which tells the records' stamps that are too far ahead (hlc.ts).
    await store.setServerTime(page.now, Math.round((sent + now()) / 2));
    cursor ??= page.cursor ?? 0;
    const opened = await Promise.all(
      page.records.map(async (record) => ({
        ...record,
        fields: await openFields(keys?.records ?? null, space, record.id, record.fields),
      })),
    );
    await store.applyRecords(space, opened);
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

/** A space as this device has it; a space it doesn't know is taken as one that isn't encrypted. */
async function spaceOf(store: LocalStore, id: string): Promise<StoredSpace> {
  return (
    (await store.spaces()).find((space) => space.id === id) ?? { id, cursor: null, role: "owner", personal: false }
  );
}

/** A space's versions as they go: sealed where their page is. Throws KeyMissing without the key. */
async function sealVersions(
  store: LocalStore,
  keys: Keys | null,
  space: StoredSpace,
  versions: { id: string; page: string; madeAt: number; snapshot: unknown }[],
): Promise<{ id: string; page: string; madeAt: number; snapshot: unknown }[]> {
  const sealer = new Sealer(store, keys);
  return Promise.all(
    versions.map(async ({ id, page, madeAt, snapshot }) => {
      if (!(await sealer.isSealed(space, "page", page))) return { id, page, madeAt, snapshot };
      if (keys === null) throw new KeyMissing();
      return { id, page, madeAt, snapshot: await sealSnapshot(keys, space.id, id, page, snapshot, filesIn(snapshot)) };
    }),
  );
}

/** The files a snapshot uses, for the server's file trash, which can't read a sealed one. */
export function filesIn(snapshot: unknown): string[] {
  const ids = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      const id = fileIdOf(value);
      if (id !== null) ids.add(id);
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, item] of Object.entries(value)) if (key !== "cover") visit(item);
    }
  };
  visit(snapshot);
  return [...ids];
}
