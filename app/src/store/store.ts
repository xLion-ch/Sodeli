import {
  databaseName,
  openDatabase,
  type OutboxEntry,
  result,
  type StoredRecord,
  type StoredSpace,
  SYNC_LOG_LIMIT,
  type SyncLogEntry,
  transact,
} from "./db";
import { derivedFields, isPlainValue } from "./derived";
import { MAX_AHEAD_MS, newNode, parse, receive, tick } from "./hlc";
import { newId } from "./ids";
import { apply, type Change, mergeRecord } from "./merge";

/**
 * The account's local store, which the app reads and writes, and nothing else: the UI never waits for the network.
 * Each write is a change, applied to its record and queued in the outbox in the same transaction, from where the sync
 * pushes it (sync.ts). Listeners hear of every write, here and in the app's other tabs.
 */
export class LocalStore {
  private readonly listeners = new Set<() => void>();
  private readonly editListeners = new Set<(space: string, pages: string[]) => void>();
  private readonly moveListeners = new Set<(space: string, pages: string[]) => void>();
  private beforePull: ((space: string, pages: string[]) => Promise<void>) | null = null;
  private readonly channel: BroadcastChannel | null;
  readonly db: IDBDatabase;
  readonly name: string;
  /** The wall time to stamp changes with, which the server's clock corrects (clockOffset in meta). */
  readonly now: () => number;

  private constructor(db: IDBDatabase, name: string, now: () => number = () => Date.now()) {
    this.db = db;
    this.name = name;
    this.now = now;
    this.channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(name);
    if (this.channel) this.channel.onmessage = () => this.emit();
  }

  static async open(userId: number, now?: () => number): Promise<LocalStore> {
    return LocalStore.openNamed(databaseName(userId), now);
  }

  static async openNamed(name: string, now?: () => number): Promise<LocalStore> {
    const store = new LocalStore(await openDatabase(name), name, now);
    await store.ensureNode();
    return store;
  }

  close(): void {
    this.channel?.close();
    this.db.close();
  }

  /** A record, by its space and id: ids are unique within a space. */
  get(space: string, id: string): Promise<StoredRecord | undefined> {
    return transact(this.db, ["records"], "readonly", (transaction) =>
      result(transaction.objectStore("records").get([space, id]) as IDBRequest<StoredRecord | undefined>),
    );
  }

  /** Every record of a space, deleted ones included. */
  all(space: string): Promise<StoredRecord[]> {
    return transact(this.db, ["records"], "readonly", (transaction) =>
      result(transaction.objectStore("records").index("space").getAll(space) as IDBRequest<StoredRecord[]>),
    );
  }

  /** A space's records of one type, deleted ones included. */
  list(space: string, type: string): Promise<StoredRecord[]> {
    return transact(this.db, ["records"], "readonly", (transaction) =>
      result(
        transaction.objectStore("records").index("space_type").getAll([space, type]) as IDBRequest<StoredRecord[]>,
      ),
    );
  }

  /** A space's records that belong to a page (their field `page`), such as its blocks, deleted ones included. */
  listOfPage(space: string, page: string): Promise<StoredRecord[]> {
    return transact(this.db, ["records"], "readonly", (transaction) =>
      result(
        transaction.objectStore("records").index("space_page").getAll([space, page]) as IDBRequest<StoredRecord[]>,
      ),
    );
  }

  /** The records, of any space, that link to a page (their field `links`), deleted ones included. */
  linkingTo(page: string): Promise<StoredRecord[]> {
    return transact(this.db, ["records"], "readonly", (transaction) =>
      result(transaction.objectStore("records").index("links").getAll(page) as IDBRequest<StoredRecord[]>),
    );
  }

  /** Sets fields of a record, which it creates if it's new. */
  async write(space: string, record: string, type: string, set: Record<string, unknown>): Promise<Change> {
    const [change] = await this.writeMany(space, [{ record, type, set }]);
    return change!;
  }

  /**
   * Sets fields of several records of a space in one transaction, in order: all of them are saved and queued, or
   * none. Each is a change of its own, stamped after the one before, with the fields derived from what it sets
   * (derived.ts). `quiet` writes, such as a rewrite's, aren't edits: no versions follow from them. `whole` writes set
   * every field of their records, which their changes still waiting then stand for: those leave the outbox.
   */
  async writeMany(
    space: string,
    writes: { record: string; type: string; set: Record<string, unknown> }[],
    { quiet = false, whole = false }: { quiet?: boolean; whole?: boolean } = {},
  ): Promise<Change[]> {
    if (writes.length === 0) return [];
    const pages = new Set<string>();
    /** Pages moved under a parent that's plain, or isn't, unlike before: their subtrees follow (onMove). */
    const moved: string[] = [];
    const changes = await transact(this.db, ["records", "outbox", "meta"], "readwrite", async (transaction) => {
      const meta = transaction.objectStore("meta");
      const [node, last, offset] = await Promise.all([
        result(meta.get("node") as IDBRequest<string>),
        result(meta.get("clock") as IDBRequest<string | undefined>),
        result(meta.get("clockOffset") as IDBRequest<number | undefined>),
      ]);
      const records = transaction.objectStore("records");
      const outbox = transaction.objectStore("outbox");
      if (whole) {
        const written = new Set(writes.map((write) => write.record));
        for (const entry of (await result(outbox.index("space").getAll(space))) as OutboxEntry[]) {
          if (written.has(entry.record)) outbox.delete(entry.seq!);
        }
      }
      let clock = last ?? null;
      const changes: Change[] = [];
      for (const { record, type, set } of writes) {
        clock = tick(clock, node, this.now() + (offset ?? 0), offset !== undefined);
        const existing = await result(records.get([space, record]) as IDBRequest<StoredRecord | undefined>);
        const fields = { ...existing?.fields, ...set };
        const parent = type === "page" && typeof fields.parent === "string" ? fields.parent : null;
        const parentRecord =
          parent === null
            ? undefined
            : await result(records.get([space, parent]) as IDBRequest<StoredRecord | undefined>);
        const parentPlain = isPlainValue(parentRecord?.fields.plain);
        const derived = derivedFields(type, existing?.fields, fields, parentPlain);
        const change: Change = { id: newId(), space, record, type, set: { ...set, ...derived }, hlc: clock };
        if (existing && type === "page" && "parent" in set && set.parent !== existing.fields.parent) {
          if (isPlainValue(fields.plain) !== parentPlain) moved.push(record);
        }
        const updated = apply(existing, change);
        if (updated) records.put(updated);
        const page = pageOf(type, record, updated ?? existing);
        if (page !== null) pages.add(page);
        outbox.add(change satisfies OutboxEntry);
        changes.push(change);
      }
      meta.put(clock, "clock");
      return changes;
    });
    this.changed();
    if (!quiet) for (const listener of this.editListeners) listener(space, [...pages]);
    if (moved.length > 0) for (const listener of this.moveListeners) listener(space, moved);
    return changes;
  }

  /**
   * Calls `listener` with the pages moved under a parent whose plainness differs from theirs (derived.ts): in an
   * encrypted space, their subtrees are rewritten to match (crypto/rewrite.ts).
   */
  onMove(listener: (space: string, pages: string[]) => void): () => void {
    this.moveListeners.add(listener);
    return () => this.moveListeners.delete(listener);
  }

  /** Calls `listener` with the pages each write here changed (a page's own record, or its blocks). */
  onEdit(listener: (space: string, pages: string[]) => void): () => void {
    this.editListeners.add(listener);
    return () => this.editListeners.delete(listener);
  }

  /** Runs `hook` with the pages that changes pulled from the server will change, before they're applied. */
  setBeforePull(hook: ((space: string, pages: string[]) => Promise<void>) | null): void {
    this.beforePull = hook;
  }

  /** Creates a record, and answers its id. */
  async create(space: string, type: string, fields: Record<string, unknown>): Promise<string> {
    const id = newId();
    await this.write(space, id, type, fields);
    return id;
  }

  /** The spaces on this device, the personal one first. */
  async spaces(): Promise<StoredSpace[]> {
    const spaces = await transact(this.db, ["spaces"], "readonly", (transaction) =>
      result(transaction.objectStore("spaces").getAll() as IDBRequest<StoredSpace[]>),
    );
    return spaces.sort((a, b) => Number(b.personal) - Number(a.personal));
  }

  /**
   * Creates a space, offline if need be: the server makes it, with this account as owner, on its first push. Its name
   * is a record in it, of type "space" and with the space's id.
   */
  async createSpace(name: string): Promise<string> {
    const id = newId();
    await transact(this.db, ["spaces", "meta"], "readwrite", async (transaction) => {
      // Encrypted from the start while the account encrypts, as the server makes it (ChangesAction).
      const encryption = (await result(transaction.objectStore("meta").get("accountEncryption"))) as
        { state?: string } | undefined;
      const encrypted = encryption?.state === "enabling" || encryption?.state === "on";
      transaction
        .objectStore("spaces")
        .put({ id, cursor: null, role: "owner", personal: false, encrypted } satisfies StoredSpace);
    });
    await this.write(id, id, "space", { name });
    return id;
  }

  /**
   * Takes in the server's list of the account's spaces: new ones join, with nothing pulled yet, and known ones get
   * their role. A space it no longer lists was left, or the account was taken out of it: it's forgotten here
   * (forgetSpace()), unless it's new here and not pushed yet, never pulled and with changes waiting. Answers the
   * spaces forgotten.
   */
  async updateSpaces(
    listed: { id: string; role: StoredSpace["role"]; personal: boolean; encrypted?: boolean }[],
  ): Promise<string[]> {
    const gone = await transact(this.db, ["spaces", "outbox"], "readwrite", async (transaction) => {
      const spaces = transaction.objectStore("spaces");
      const outbox = transaction.objectStore("outbox").index("space");
      const gone: string[] = [];
      for (const known of (await result(spaces.getAll())) as StoredSpace[]) {
        if (listed.some((space) => space.id === known.id)) continue;
        if (known.cursor !== null || (await result(outbox.count(known.id))) === 0) gone.push(known.id);
      }
      for (const { id, role, personal, encrypted } of listed) {
        const known = (await result(spaces.get(id))) as StoredSpace | undefined;
        spaces.put({
          id,
          cursor: known?.cursor ?? null,
          role,
          personal,
          encrypted: encrypted ?? known?.encrypted ?? false,
        } satisfies StoredSpace);
      }
      return gone;
    });
    for (const space of gone) await this.forgetSpace(space);
    this.changed();
    return gone;
  }

  /**
   * Deletes a space from this device, everything of it: its records, its changes waiting to be pushed, its versions,
   * its files and its sync history. For a space the account left, or was taken out of, whose server refuses it now.
   */
  async forgetSpace(space: string): Promise<void> {
    const stores = ["spaces", "records", "outbox", "versions", "files", "syncLog"];
    await transact(this.db, stores, "readwrite", async (transaction) => {
      transaction.objectStore("spaces").delete(space);
      const records = transaction.objectStore("records");
      for (const key of await result(records.index("space").getAllKeys(space))) records.delete(key);
      const outbox = transaction.objectStore("outbox");
      for (const key of await result(outbox.index("space").getAllKeys(space))) outbox.delete(key);
      const log = transaction.objectStore("syncLog");
      for (const key of await result(log.index("space").getAllKeys(space))) log.delete(key);
      // Their keys are [space, id], and every [space, id] sorts between [space] and [space, []].
      const inSpace = IDBKeyRange.bound([space], [space, []]);
      transaction.objectStore("versions").delete(inSpace);
      transaction.objectStore("files").delete(inSpace);
    });
    this.changed();
  }

  /**
   * The next push: the oldest changes waiting, at most `limit`, all of the space of the oldest one, in the order they
   * were made, but for those of the spaces `skipped`. Null when no other change waits.
   */
  nextPush(
    limit: number,
    skipped: ReadonlySet<string> = new Set(),
  ): Promise<{ space: string; entries: OutboxEntry[] } | null> {
    return transact(this.db, ["outbox"], "readonly", async (transaction) => {
      const outbox = transaction.objectStore("outbox");
      let oldest: OutboxEntry | undefined;
      if (skipped.size === 0) {
        [oldest] = (await result(outbox.getAll(null, 1))) as OutboxEntry[];
      } else {
        // The oldest of another space: the first of each space, as its index lists them, then the oldest of those.
        const spaces = await new Promise<string[]>((resolve, reject) => {
          const found: string[] = [];
          const request = outbox.index("space").openKeyCursor(null, "nextunique");
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return resolve(found);
            found.push(cursor.key as string);
            cursor.continue();
          };
          request.onerror = () => reject(request.error ?? new Error("IndexedDB cursor failed"));
        });
        const firsts = await Promise.all(
          spaces
            .filter((space) => !skipped.has(space))
            .map((space) => result(outbox.index("space").get(space)) as Promise<OutboxEntry | undefined>),
        );
        oldest = firsts.filter((entry) => entry !== undefined).sort((a, b) => a.seq! - b.seq!)[0];
      }
      if (!oldest) return null;
      // An index lists equal keys in the order of their primary keys: here, the order the changes were made in.
      const entries = (await result(outbox.index("space").getAll(oldest.space, limit))) as OutboxEntry[];
      return { space: oldest.space, entries };
    });
  }

  /** Removes the changes the server confirmed from the outbox, into the sync history. */
  async confirm(seqs: number[]): Promise<void> {
    const at = this.now();
    await transact(this.db, ["outbox", "syncLog"], "readwrite", async (transaction) => {
      const outbox = transaction.objectStore("outbox");
      const sent: OutboxEntry[] = [];
      for (const seq of seqs) {
        const entry = (await result(outbox.get(seq))) as OutboxEntry | undefined;
        if (entry) sent.push(entry);
        outbox.delete(seq);
      }
      await log(transaction, "sent", at, sent);
    });
    this.changed();
  }

  /** The sync history: the last SYNC_LOG_LIMIT changes sent and received, the latest first. */
  async syncLog(): Promise<SyncLogEntry[]> {
    const entries = await transact(this.db, ["syncLog"], "readonly", (transaction) =>
      result(transaction.objectStore("syncLog").getAll() as IDBRequest<SyncLogEntry[]>),
    );
    return entries.reverse();
  }

  /**
   * Takes back changes the server refused for good, as it does a reader's, or an editor's to the space's name: they
   * leave the outbox (those of the space for which `refused` answers true), and the space starts over from the
   * server's records with its next pull, which drops what they did here. The changes still waiting are made again on
   * top (reapplyOutbox()).
   */
  async refuse(space: string, refused: (entry: OutboxEntry) => boolean): Promise<number> {
    const count = await transact(this.db, ["records", "outbox", "spaces"], "readwrite", async (transaction) => {
      const outbox = transaction.objectStore("outbox");
      let count = 0;
      for (const entry of (await result(outbox.index("space").getAll(space))) as OutboxEntry[]) {
        if (!refused(entry)) continue;
        outbox.delete(entry.seq!);
        count++;
      }
      const records = transaction.objectStore("records");
      for (const key of await result(records.index("space").getAllKeys(space))) records.delete(key);
      const spaces = transaction.objectStore("spaces");
      const known = (await result(spaces.get(space))) as StoredSpace | undefined;
      if (known) spaces.put({ ...known, cursor: null } satisfies StoredSpace);
      return count;
    });
    this.changed();
    return count;
  }

  /**
   * Stamps again the space's changes waiting to be pushed whose stamps are too far ahead of the server's time, which
   * the server refuses (409 "stamp-ahead"): made while this device's clock was off by more than hlc.ts's MAX_AHEAD_MS,
   * before it learned the server's. Each gets a new stamp, and the fields of its record that it stamped, so that the
   * record here and the server's agree. Answers how many it stamped again.
   */
  async restamp(space: string): Promise<number> {
    return transact(this.db, ["records", "outbox", "meta"], "readwrite", async (transaction) => {
      const meta = transaction.objectStore("meta");
      const records = transaction.objectStore("records");
      const outbox = transaction.objectStore("outbox");
      const node = (await result(meta.get("node"))) as string;
      let clock = ((await result(meta.get("clock"))) as string | undefined) ?? null;
      const now = await this.serverNow(meta);
      if (now === null) return 0;
      let count = 0;
      for (const entry of (await result(outbox.index("space").getAll(space))) as OutboxEntry[]) {
        if (parse(entry.hlc).wall <= now + MAX_AHEAD_MS) continue;
        clock = tick(clock, node, now);
        const record = (await result(records.get([space, entry.record]))) as StoredRecord | undefined;
        if (record) {
          const stamps = { ...record.stamps };
          for (const field of Object.keys(entry.set)) if (stamps[field] === entry.hlc) stamps[field] = clock;
          records.put({ ...record, stamps });
        }
        outbox.put({ ...entry, hlc: clock } satisfies OutboxEntry);
        count++;
      }
      if (clock !== null) meta.put(clock, "clock");
      return count;
    });
  }

  /**
   * Starts the space over from the server's records with its next pull, keeping what's here, which merges with them:
   * the server compacted its changes (Changes::compact()), so those after this device's cursor are gone.
   */
  async restart(space: string): Promise<void> {
    await transact(this.db, ["spaces"], "readwrite", async (transaction) => {
      const spaces = transaction.objectStore("spaces");
      const known = (await result(spaces.get(space))) as StoredSpace | undefined;
      if (known) spaces.put({ ...known, cursor: null } satisfies StoredSpace);
    });
  }

  /** Marks a space encrypted or not here, as its owner's device rewrites it (crypto/rewrite.ts). */
  async setEncrypted(space: string, encrypted: boolean): Promise<void> {
    await transact(this.db, ["spaces"], "readwrite", async (transaction) => {
      const spaces = transaction.objectStore("spaces");
      const known = (await result(spaces.get(space))) as StoredSpace | undefined;
      if (known) spaces.put({ ...known, encrypted } satisfies StoredSpace);
    });
    this.changed();
  }

  /** The records, of any space, that use a file (their field `files`). */
  usingFile(file: string): Promise<StoredRecord[]> {
    return transact(this.db, ["records"], "readonly", (transaction) =>
      result(transaction.objectStore("records").index("files").getAll(file) as IDBRequest<StoredRecord[]>),
    );
  }

  /** Applies the space's changes still waiting to be pushed to its records again, after it started over. */
  async reapplyOutbox(space: string): Promise<void> {
    const changed = await transact(this.db, ["records", "outbox"], "readwrite", async (transaction) => {
      const records = transaction.objectStore("records");
      const waiting = (await result(transaction.objectStore("outbox").index("space").getAll(space))) as OutboxEntry[];
      for (const entry of waiting) {
        const change: Change = {
          id: entry.id,
          space,
          record: entry.record,
          type: entry.type,
          set: entry.set,
          hlc: entry.hlc,
        };
        const record = (await result(records.get([space, change.record]))) as StoredRecord | undefined;
        const updated = apply(record, change);
        if (updated) records.put(updated);
      }
      return waiting.length > 0;
    });
    if (changed) this.changed();
  }

  /**
   * Applies changes pulled from the server, and moves the space's cursor on, in one transaction: either both happen,
   * or neither does and the same changes come again. Other devices' changes go into the sync history. The clock moves past every stamp it sees, so that a change made
   * here afterwards wins over them.
   */
  async applyPulled(space: string, changes: Omit<Change, "space">[], cursor: number): Promise<void> {
    if (this.beforePull && changes.length > 0) {
      const pages = new Set<string>();
      for (const change of changes) {
        const page = pageOf(
          change.type,
          change.record,
          change.set.page !== undefined ? { fields: change.set } : await this.get(space, change.record),
        );
        if (page !== null) pages.add(page);
      }
      if (pages.size > 0) await this.beforePull(space, [...pages]);
    }
    const at = this.now();
    const stores = ["records", "spaces", "meta", "syncLog"];
    const changed = await transact(this.db, stores, "readwrite", async (transaction) => {
      const records = transaction.objectStore("records");
      const meta = transaction.objectStore("meta");
      const node = (await result(meta.get("node"))) as string;
      let clock = ((await result(meta.get("clock"))) as string | undefined) ?? null;
      const now = await this.serverNow(meta);
      // This device's own changes come back too: the history has them as sent already.
      const received = changes.filter((change) => parse(change.hlc).node !== node);
      let changed = await log(
        transaction,
        "received",
        at,
        received.map((change) => ({ ...change, space })),
      );
      for (const change of changes) {
        clock = receive(clock, change.hlc, node, now);
        const record = (await result(records.get([space, change.record]))) as StoredRecord | undefined;
        const updated = apply(record, { ...change, space });
        if (updated) {
          records.put(updated);
          changed = true;
        }
      }
      if (clock !== null) meta.put(clock, "clock");
      const spaces = transaction.objectStore("spaces");
      const known = (await result(spaces.get(space))) as StoredSpace | undefined;
      if (known && (known.cursor === null || known.cursor < cursor))
        spaces.put({ ...known, cursor } satisfies StoredSpace);
      return changed;
    });
    if (changed) this.changed();
  }

  /** Merges records as the server has them into this device's: a new device's start. */
  async applyRecords(space: string, theirs: Omit<StoredRecord, "space">[]): Promise<void> {
    const changed = await transact(this.db, ["records", "meta"], "readwrite", async (transaction) => {
      const records = transaction.objectStore("records");
      const meta = transaction.objectStore("meta");
      const node = (await result(meta.get("node"))) as string;
      let clock = ((await result(meta.get("clock"))) as string | undefined) ?? null;
      const now = await this.serverNow(meta);
      let changed = false;
      for (const record of theirs) {
        for (const stamp of Object.values(record.stamps)) clock = receive(clock, stamp, node, now);
        const mine = (await result(records.get([space, record.id]))) as StoredRecord | undefined;
        const merged = mergeRecord(mine, { ...record, space });
        if (merged) {
          records.put(merged);
          changed = true;
        }
      }
      if (clock !== null) meta.put(clock, "clock");
      return changed;
    });
    if (changed) this.changed();
  }

  /** The wall time as the server's corrects it, or null while this device hasn't learned the server's time. */
  private async serverNow(meta: IDBObjectStore): Promise<number | null> {
    const offset = (await result(meta.get("clockOffset"))) as number | undefined;
    return offset === undefined ? null : this.now() + offset;
  }

  /** Corrects the clock by the server's: its time `serverNow`, as this device's clock read `localNow`. */
  async setServerTime(serverNow: number, localNow: number): Promise<void> {
    await transact(this.db, ["meta"], "readwrite", (transaction) => {
      transaction.objectStore("meta").put(serverNow - localNow, "clockOffset");
    });
  }

  /** How many changes, and files added here, wait to be pushed: of every space, or of one. */
  pending(space?: string): Promise<number> {
    return transact(this.db, ["outbox", "files"], "readonly", async (transaction) => {
      const outbox = transaction.objectStore("outbox");
      const uploads = transaction.objectStore("files").index("upload");
      if (space === undefined) {
        const [changes, files] = await Promise.all([result(outbox.count()), result(uploads.count())]);
        return changes + files;
      }
      const [changes, files] = await Promise.all([
        result(outbox.index("space").count(space)),
        result(uploads.getAllKeys(1)),
      ]);
      return changes + (files as unknown as [string, string][]).filter(([of]) => of === space).length;
    });
  }

  /** Calls `listener` after every write, here or in another tab. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Tells this tab's listeners and the other tabs that the store changed. */
  changed(): void {
    this.emit();
    this.channel?.postMessage("changed");
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  /** Gives a new store its node, the id in its clock's stamps. */
  private ensureNode(): Promise<void> {
    return transact(this.db, ["meta"], "readwrite", async (transaction) => {
      const meta = transaction.objectStore("meta");
      if ((await result(meta.get("node"))) === undefined) meta.put(newNode(), "node");
    });
  }
}

/**
 * Adds changes to the sync history, and lets go of the oldest beyond SYNC_LOG_LIMIT. Answers whether it added any.
 */
async function log(
  transaction: IDBTransaction,
  direction: SyncLogEntry["direction"],
  at: number,
  changes: Change[],
): Promise<boolean> {
  if (changes.length === 0) return false;
  const store = transaction.objectStore("syncLog");
  for (const { space, record, type, set, hlc } of changes.slice(-SYNC_LOG_LIMIT)) {
    store.add({ direction, at, space, record, type, fields: Object.keys(set), hlc } satisfies SyncLogEntry);
  }
  const excess = (await result(store.count())) - SYNC_LOG_LIMIT;
  if (excess > 0) {
    const oldest = (await result(store.getAllKeys(null, excess))) as number[];
    store.delete(IDBKeyRange.upperBound(oldest[oldest.length - 1]!));
  }
  return true;
}

/** The page a record belongs to: a page itself, or a block's page. */
function pageOf(type: string, id: string, record: { fields: Record<string, unknown> } | undefined): string | null {
  if (type === "page") return id;
  const page = record?.fields.page;
  return type === "block" && typeof page === "string" ? page : null;
}
