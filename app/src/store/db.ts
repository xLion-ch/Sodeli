import { forgetAccountKeys } from "./accountKeys";
import type { Change } from "./merge";

/**
 * The device's local store: an IndexedDB database per account, the same in the browser and in the desktop app
 * (whose sodeli://app origin keeps its own). The app reads and writes only here, and syncs from here.
 *
 * Its schema grows by migrations, as the server's does: each entry of MIGRATIONS upgrades the database by one version,
 * and the database's version is their count. Never change one that has shipped: add another.
 */

/** A record: a page, a block, a space's name… Its fields' values are JSON, each with the stamp that set it. */
export interface StoredRecord {
  id: string;
  space: string;
  type: string;
  fields: Record<string, unknown>;
  /** Per field, the hybrid logical clock stamp of the change that set it (hlc.ts). */
  stamps: Record<string, string>;
}

/** A change made on this device and not yet confirmed by the server, in the order it was made. */
export interface OutboxEntry extends Change {
  /** The outbox's own order, from IndexedDB. */
  seq?: number;
}

/** A space this device syncs, and how far: the server's cursor of its changes, null until the first pull. */
export interface StoredSpace {
  id: string;
  cursor: number | null;
  role: "owner" | "editor" | "reader";
  /** The account's own space, which came with it. */
  personal: boolean;
  /** Whether its content is sealed on the server: as the server says, and new ones as the account. */
  encrypted?: boolean;
}

/**
 * A page's version on this device: one made here, waiting to be uploaded until the server has it, or one the server
 * listed, kept here once seen. Its snapshot is null until it's fetched.
 */
export interface StoredVersion {
  space: string;
  id: string;
  page: string;
  madeAt: number;
  author: string | null;
  device: string | null;
  snapshot: unknown;
  /** 1 while it waits to be uploaded, absent after: IndexedDB indexes only the versions that have it. */
  upload?: 1;
}

/**
 * A file in pages: one added here, waiting to be uploaded until the server has it, or one fetched from the server.
 * Its contents stay here once it's here.
 */
export interface StoredFile {
  space: string;
  id: string;
  name: string;
  /** Its MIME type, as the browser or the server named it. */
  type: string;
  size: number;
  blob: Blob;
  /** When it was added here, or fetched. */
  addedAt: number;
  /** 1 while it waits to be uploaded, absent after: IndexedDB indexes only the files that have it. */
  upload?: 1;
  /** Why the server refused it, which it will again: it stays on this device only. */
  refused?: string;
}

/**
 * A change the sync sent to the server or received from it, for the sync history: which record, and which of its
 * fields, without their values. Only the last SYNC_LOG_LIMIT stay.
 */
export interface SyncLogEntry {
  /** The history's own order, from IndexedDB. */
  seq?: number;
  direction: "sent" | "received";
  /** When this device sent or received it, in milliseconds. */
  at: number;
  space: string;
  record: string;
  type: string;
  fields: string[];
  hlc: string;
}

export const SYNC_LOG_LIMIT = 200;

export type Migration = (db: IDBDatabase, transaction: IDBTransaction) => void;

export const MIGRATIONS: readonly Migration[] = [
  // 1: records by space and id, the outbox, the spaces with their cursors, and meta for the clock.
  (db) => {
    const records = db.createObjectStore("records", { keyPath: ["space", "id"] });
    records.createIndex("space", "space");
    records.createIndex("space_type", ["space", "type"]);
    const outbox = db.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
    outbox.createIndex("space", "space");
    db.createObjectStore("spaces", { keyPath: "id" });
    db.createObjectStore("meta");
  },
  // 2: records by the page they belong to, such as a page's blocks.
  (_db, transaction) => {
    transaction.objectStore("records").createIndex("space_page", ["space", "fields.page"]);
  },
  // 3: records by the pages they link to (their field `links`, a list of page ids), for the pages that link here.
  (_db, transaction) => {
    transaction.objectStore("records").createIndex("links", "fields.links", { multiEntry: true });
  },
  // 4: pages' versions, by space and id, by page, and those waiting to be uploaded (only they have `upload`).
  (db) => {
    const versions = db.createObjectStore("versions", { keyPath: ["space", "id"] });
    versions.createIndex("space_page", ["space", "page"]);
    versions.createIndex("upload", "upload");
  },
  // 5: files in pages, by space and id, and those waiting to be uploaded (only they have `upload`).
  (db) => {
    db.createObjectStore("files", { keyPath: ["space", "id"] }).createIndex("upload", "upload");
  },
  // 6: records by the files they use (their field `files`, a list of ids), for whether a file is in plain pages.
  (_db, transaction) => {
    transaction.objectStore("records").createIndex("files", "fields.files", { multiEntry: true });
  },
  // 7: the sync history, the changes sent and received in order, by space.
  (db) => {
    db.createObjectStore("syncLog", { keyPath: "seq", autoIncrement: true }).createIndex("space", "space");
  },
];

/** The account's database's name. Logout deletes it. */
export function databaseName(userId: number): string {
  return `sodeli-${userId}`;
}

/** Opens the database, migrated to the newest version. */
export function openDatabase(name: string, migrations: readonly Migration[] = MIGRATIONS): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, migrations.length);
    request.onupgradeneeded = (event) => {
      const transaction = request.transaction!;
      for (let version = event.oldVersion; version < migrations.length; version++) {
        migrations[version]!(request.result, transaction);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version, opened in another tab, or a deletion: this tab lets go, so that one can go ahead.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error(`Can't open ${name}`));
    request.onblocked = () => reject(new Error(`${name} is open in an older version elsewhere`));
  });
}

/** Deletes a database, such as the account's at logout. */
export function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error(`Can't delete ${name}`));
  });
}

/** The names of the accounts' local stores on this device, or none where the browser can't list them. */
export async function localStores(): Promise<string[]> {
  if (typeof indexedDB.databases !== "function") return [];
  return (await indexedDB.databases())
    .map(({ name }) => name)
    .filter((name): name is string => name !== undefined && /^sodeli-\d+$/.test(name));
}

/**
 * Deletes the local stores of every account but this one, with what localStorage keeps of them (accountKeys.ts). A
 * device logged out by the server, its token revoked or expired, keeps its store, as it couldn't ask about changes not
 * pushed: logging in again as the same account pushes them, as another deletes them.
 */
export async function deleteOtherAccounts(userId: number): Promise<void> {
  const keep = databaseName(userId);
  forgetAccountKeys({ except: keep });
  for (const name of await localStores()) {
    if (name !== keep) await deleteDatabase(name);
  }
}

/** Deletes every account's local store, and what localStorage keeps of them: the desktop app's, as it changes servers. */
export async function deleteAllAccounts(): Promise<void> {
  forgetAccountKeys("all");
  for (const name of await localStores()) await deleteDatabase(name);
}

/** One request's result. */
export function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

/**
 * Runs `work` in one transaction, and answers what it answered once the transaction committed: all of it is written,
 * or none of it. `work` must only use the transaction, without awaiting anything else, or IndexedDB ends it early.
 */
export function transact<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    let value: T;
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    const fail = (error: unknown) => {
      try {
        transaction.abort();
      } catch {
        // Ended already.
      }
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    try {
      Promise.resolve(work(transaction)).then((answer) => (value = answer), fail);
    } catch (error) {
      fail(error);
    }
  });
}
