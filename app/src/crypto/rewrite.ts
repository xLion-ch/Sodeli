import type { BackupVersion, EncryptionState } from "../api/client";
import { result, type StoredRecord, type StoredSpace, transact } from "../store/db";
import { isPlainValue } from "../store/derived";
import type { LocalStore } from "../store/store";
import { filesIn } from "../store/sync";
import { isSealed } from "./cipher";
import { type FileBody, isSealedSnapshot, openFile, openSnapshot, sealFile, sealSnapshot } from "./files";
import { keepAccountEncryption, loadKeys, toAccountEncryption } from "./keyStore";
import { Sealer } from "./sealer";

/**
 * Rewriting what the server has, sealed or in plaintext, done by one device, a step at a time, and
 * resumable: what's left is kept in the store's meta, and goes on after the app was closed or the server couldn't be
 * reached. Nothing on the server runs long.
 *
 * A rewrite writes every record again, whole, with new stamps (quietly: they aren't edits), in place of its changes
 * still waiting, which the sync then pushes sealed or not, as each record is now (crypto/sealer.ts); then it replaces
 * the versions and files the server has, where they're sealed unlike they should be; then, where plaintext went, the
 * server compacts the space, so that its old changes go too. The jobs:
 *
 * - enable: every encrypted space of the account's, sealed, but for what calendars and links show; then the account's
 *   encryption is on.
 * - disable: every encrypted space unmarked and rewritten in plaintext; then it's off.
 * - share-page / seal-page: a page and its subpages made plain (for a link, or a calendar), or sealed again.
 * - share-space / seal-space: a space unmarked and in plaintext (for an invitation), or marked and sealed again.
 */
export type RewriteJob =
  | { kind: "enable" }
  | { kind: "disable" }
  | { kind: "share-page"; space: string; page: string }
  | { kind: "seal-page"; space: string; page: string }
  | { kind: "share-space"; space: string }
  | { kind: "seal-space"; space: string };

const STEPS = ["prepare", "pull", "records", "push", "versions", "files", "compact"] as const;
export type RewriteStep = (typeof STEPS)[number] | "finish";

/** A job under way: which of its spaces, which step, from where in it, and how much it did. */
export interface RewriteProgress {
  job: RewriteJob;
  spaces: string[] | null;
  space: number;
  step: RewriteStep;
  after: string | null;
  done: number;
  /** Why it stopped, if it did: it goes on with the next sync. */
  error: string | null;
}

/** What a rewrite asks of the server (api/client.ts; a fake in the tests). */
export interface RewriteServer {
  allVersions(space: string, after: string | null): Promise<{ versions: BackupVersion[]; next: string | null }>;
  pushVersions(
    space: string,
    versions: { id: string; page: string; madeAt: number; snapshot: unknown }[],
    replace: boolean,
  ): Promise<{ stored: number }>;
  spaceFiles(
    space: string,
    after: string | null,
  ): Promise<{ files: { id: string; name: string; type: string; size: number }[]; next: string | null }>;
  downloadStoredFile(space: string, id: string): Promise<FileBody>;
  uploadFile(space: string, id: string, file: FileBody, replace: boolean): Promise<{ stored: boolean }>;
  markSpace(space: string, encrypted: boolean): Promise<{ encrypted: boolean }>;
  compactSpace(space: string): Promise<{ cursor: number }>;
  /** The pages of a space that have a link: none from a server that doesn't know. */
  linkedPages(space: string): Promise<string[]>;
  finishEncryption(): Promise<EncryptionState>;
}

export interface RewriteContext {
  store: LocalStore;
  server: RewriteServer;
  /** Pushes and pulls now; throws when the server can't be reached or fails. */
  sync(): Promise<void>;
}

const META = "rewrites";
/** Records written at once. */
const CHUNK = 200;
/** Versions replaced at once, as the server takes them (Versions::PAGE). */
const VERSIONS_CHUNK = 20;

/** The jobs waiting, the one under way first. */
export async function loadRewrites(store: LocalStore): Promise<RewriteProgress[]> {
  return transact(store.db, ["meta"], "readonly", async (transaction) => {
    const stored = (await result(transaction.objectStore("meta").get(META))) as RewriteProgress[] | undefined;
    return stored ?? [];
  });
}

async function saveRewrites(store: LocalStore, rewrites: RewriteProgress[]): Promise<void> {
  await transact(store.db, ["meta"], "readwrite", (transaction) => {
    transaction.objectStore("meta").put(rewrites, META);
  });
  store.changed();
}

/** Queues a job, and runs the queue. */
export async function startRewrite(context: RewriteContext, job: RewriteJob): Promise<void> {
  const rewrites = await loadRewrites(context.store);
  if (!rewrites.some((rewrite) => JSON.stringify(rewrite.job) === JSON.stringify(job))) {
    rewrites.push({ job, spaces: null, space: 0, step: "prepare", after: null, done: 0, error: null });
    await saveRewrites(context.store, rewrites);
  }
  await runRewrites(context);
}

let running: Promise<void> | null = null;

/** Runs the jobs waiting, one after the other, from where each stopped; one run at a time. */
export function runRewrites(context: RewriteContext): Promise<void> {
  running ??= (async () => {
    try {
      for (;;) {
        const [progress] = await loadRewrites(context.store);
        if (!progress) return;
        try {
          await run(context, progress);
        } catch (error) {
          await update(context.store, { ...progress, error: error instanceof Error ? error.message : String(error) });
          throw error;
        }
        await saveRewrites(context.store, (await loadRewrites(context.store)).slice(1));
      }
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Whether a rewrite runs here now. */
export function isRewriting(): boolean {
  return running !== null;
}

async function update(store: LocalStore, progress: RewriteProgress): Promise<void> {
  const rewrites = await loadRewrites(store);
  rewrites[0] = progress;
  await saveRewrites(store, rewrites);
}

async function run(context: RewriteContext, start: RewriteProgress): Promise<void> {
  const { store } = context;
  let progress: RewriteProgress = { ...start, error: null };
  const save = async (next: Partial<RewriteProgress>) => {
    progress = { ...progress, ...next };
    await update(store, progress);
  };
  if (progress.spaces === null) await save({ spaces: await spacesOf(context, progress.job) });
  const spaces = progress.spaces!;
  while (progress.space < spaces.length) {
    const space = spaces[progress.space]!;
    let step = STEPS.indexOf(progress.step as (typeof STEPS)[number]);
    for (; step < STEPS.length; step++) {
      await save({ step: STEPS[step]! });
      await runStep(context, progress, space, (next) => save(next));
      await save({ after: null });
    }
    await save({ space: progress.space + 1, step: "prepare", after: null });
  }
  await save({ step: "finish" });
  if (progress.job.kind === "enable" || progress.job.kind === "disable") {
    await keepAccountEncryption(store, toAccountEncryption(await context.server.finishEncryption()));
  }
}

/** The spaces a job rewrites. */
async function spacesOf(context: RewriteContext, job: RewriteJob): Promise<string[]> {
  if (job.kind !== "enable" && job.kind !== "disable") return [job.space];
  // As the server marked them, which the sync tells.
  await context.sync();
  return (await context.store.spaces()).filter((space) => space.encrypted === true).map((space) => space.id);
}

async function runStep(
  context: RewriteContext,
  progress: RewriteProgress,
  spaceId: string,
  save: (next: Partial<RewriteProgress>) => Promise<void>,
): Promise<void> {
  const { store, server, job } = { ...context, job: progress.job };
  switch (progress.step) {
    case "prepare":
      return prepare(context, job, spaceId);
    case "pull":
      return context.sync();
    case "records": {
      const records = await recordsOf(store, job, spaceId);
      // What calendars and links show first, whole, wherever this step goes on from, and not again with the rest: written again,
      // its pages' flags would go behind the properties, views and calendars the server takes only after them.
      const pages = await keptPlainOf(context, job, spaceId, records);
      await writeWhole(store, job, spaceId, shown(records, pages), pages);
      // A page's own flag before its subpages': half pulled by another device, a sealed subpage under a plain page
      // would be taken for one left behind (strayPages()), and shared again.
      if (job.kind === "share-page" || job.kind === "seal-page") {
        const root = records.filter((record) => record.type === "page" && record.id === job.page);
        if (progress.after === null) await writeWhole(store, job, spaceId, root, pages);
      }
      const rest = records.filter((record) => !isIn(record, pages));
      let after = progress.after;
      for (;;) {
        const chunk = rest.filter((record) => after === null || order(record) > after).slice(0, CHUNK);
        if (chunk.length === 0) return;
        await writeWhole(store, job, spaceId, chunk, pages);
        after = order(chunk.at(-1)!);
        await save({ after, done: progress.done + chunk.length });
        progress = { ...progress, after, done: progress.done + chunk.length };
      }
    }
    case "push": {
      // Gone on from here after an older app's records step, which sealed what calendars or links show: written as
      // above.
      const records = await recordsOf(store, job, spaceId);
      const pages = await keptPlainOf(context, job, spaceId, records);
      const kept = shown(records, pages);
      if (kept.some((record) => record.type === "page" && !isPlainValue(record.fields.plain))) {
        await writeWhole(store, job, spaceId, kept, pages);
      }
      for (let tries = 0; (await waiting(store, spaceId)) > 0; tries++) {
        if (tries > 0 && tries % 5 === 0) throw new Error("push-stalled");
        await context.sync();
      }
      return;
    }
    case "versions":
      return rewriteVersions(context, progress, spaceId, save);
    case "files":
      return rewriteFiles(context, progress, spaceId, save);
    case "compact":
      // Where sealed records replaced plaintext ones, their old changes go too.
      if (job.kind === "enable" || job.kind === "disable" || job.kind === "seal-page" || job.kind === "seal-space") {
        await server.compactSpace(spaceId);
        // This device pulled every change up to here: it goes on from the server's records, as every device does.
        await store.restart(spaceId);
        await context.sync();
      }
      return;
  }
}

/**
 * The pages calendars and links show, which a job sealing a whole space keeps plain: those links show are the
 * server's to tell, as only it knows the links.
 */
async function keptPlainOf(
  context: RewriteContext,
  job: RewriteJob,
  space: string,
  records: StoredRecord[],
): Promise<Set<string>> {
  if (job.kind !== "enable" && job.kind !== "seal-space") return new Set<string>();
  const pages = calendared(records);
  for (const linked of await context.server.linkedPages(space)) {
    const page = records.find((record) => record.id === linked && record.type === "page");
    if (page) for (const id of subtree(records, page.id)) pages.add(id);
  }
  return pages;
}

/** Writes records again, whole, in place of their changes still waiting. */
async function writeWhole(
  store: LocalStore,
  job: RewriteJob,
  space: string,
  records: StoredRecord[],
  keptPlain: Set<string>,
): Promise<void> {
  for (let index = 0; index < records.length; index += CHUNK) {
    const chunk = records.slice(index, index + CHUNK);
    await store.writeMany(
      space,
      chunk.map((record) => ({ record: record.id, type: record.type, set: rewritten(job, record, keptPlain) })),
      { quiet: true, whole: true },
    );
  }
}

/**
 * What calendars and links show: the records of these pages, pages first. The server takes a calendar, and the
 * plaintext of its database's pages, only once those pages are plain on the server, so these go before anything else
 * of theirs.
 */
function shown(records: StoredRecord[], pages: Set<string>): StoredRecord[] {
  return records.filter((record) => isIn(record, pages));
}

/** Marks the space, or flags the pages, as the job makes them, here and on the server. */
async function prepare(context: RewriteContext, job: RewriteJob, spaceId: string): Promise<void> {
  const { store, server } = context;
  switch (job.kind) {
    case "disable":
    case "share-space":
      await server.markSpace(spaceId, false);
      await store.setEncrypted(spaceId, false);
      return;
    case "seal-space":
      await server.markSpace(spaceId, true);
      await store.setEncrypted(spaceId, true);
      return;
    case "enable":
      await store.setEncrypted(spaceId, true);
      return;
    default:
      // The pages' flags are written with them, as the records step rewrites them.
      return;
  }
}

/**
 * The records a job rewrites: a space's every one, deleted ones too, or a page's subtree (its pages, their blocks,
 * their databases' properties, views and calendars), pages first, so that the server knows a page is plain before
 * its blocks come in plaintext.
 */
async function recordsOf(store: LocalStore, job: RewriteJob, space: string): Promise<StoredRecord[]> {
  const all = await store.all(space);
  if (job.kind !== "share-page" && job.kind !== "seal-page") return all.sort(byOrder);
  const pages = subtree(all, job.page);
  return all.filter((record) => isIn(record, pages)).sort(byOrder);
}

/** Whether a record is of these pages: one of them, a block of one, or a property, view or calendar of one. */
function isIn(record: StoredRecord, pages: Set<string>): boolean {
  if (record.type === "page") return pages.has(record.id);
  if (record.type === "block") return pages.has(record.fields.page as string);
  if (record.type === "property" || record.type === "view" || record.type === "calendar") {
    return pages.has(record.fields.database as string);
  }
  return false;
}

/** A page and every page under it, those in the trash too. */
export function subtree(records: StoredRecord[], page: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const record of records) {
    if (record.type !== "page" || typeof record.fields.parent !== "string") continue;
    children.set(record.fields.parent, [...(children.get(record.fields.parent) ?? []), record.id]);
  }
  const pages = new Set([page]);
  for (const id of pages) for (const child of children.get(id) ?? []) pages.add(child);
  return pages;
}

/**
 * The pages sealed under a plain one, which a calendar or a link would show but the server can't read: made on a device
 * that didn't know yet that their parent had become plain. Pages in the trash too, not purged ones. Only the topmost
 * of each subtree, whose share-page job takes its subpages along: theirs is sealed.
 */
export function strayPages(records: StoredRecord[]): string[] {
  const pages = new Map<string, StoredRecord>();
  for (const record of records) if (record.type === "page") pages.set(record.id, record);
  const stray: string[] = [];
  for (const page of pages.values()) {
    if (page.fields.purged === true || isPlainValue(page.fields.plain)) continue;
    const parent = typeof page.fields.parent === "string" ? pages.get(page.fields.parent) : undefined;
    if (parent && isPlainValue(parent.fields.plain)) stray.push(page.id);
  }
  return stray.sort();
}

/**
 * Shares the pages left sealed under plain ones in the encrypted spaces this device has the key of (strayPages()),
 * each with its subpages, once no rewrite waits here: one under way could leave such pages for a moment.
 */
export async function shareStrayPages(context: RewriteContext): Promise<void> {
  const { store } = context;
  if (isRewriting() || (await loadRewrites(store)).length > 0 || (await loadKeys(store)) === null) return;
  for (const space of await store.spaces()) {
    if (space.encrypted !== true) continue;
    for (const page of strayPages(await store.all(space.id))) {
      await startRewrite(context, { kind: "share-page", space: space.id, page });
    }
  }
}

/** Pages before everything else, then by id: the order records are rewritten in, and resumed by. */
function order(record: StoredRecord): string {
  return `${record.type === "page" ? 0 : 1}:${record.id}`;
}

function byOrder(a: StoredRecord, b: StoredRecord): number {
  return order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0;
}

/**
 * The pages a calendar shows, which stay plain in an encrypted space: every database with a calendar outside the
 * trash, and every page under it.
 */
function calendared(records: StoredRecord[]): Set<string> {
  const pages = new Set<string>();
  for (const record of records) {
    if (record.type !== "calendar" || record.fields.deleted === true) continue;
    if (typeof record.fields.database !== "string") continue;
    for (const page of subtree(records, record.fields.database)) pages.add(page);
  }
  return pages;
}

/**
 * A record's fields as it's written again: whole, and plain or not as the job makes its pages. Sealing a whole space
 * keeps the pages calendars and links show plain, as sharing them makes them: calendar apps and links read them.
 */
function rewritten(job: RewriteJob, record: StoredRecord, keptPlain: Set<string>): Record<string, unknown> {
  const fields = { ...record.fields };
  if (record.type === "page" && (job.kind === "share-page" || keptPlain.has(record.id))) fields.plain = true;
  if (record.type === "page" && job.kind === "seal-page" && isPlainValue(fields.plain)) fields.plain = null;
  return fields;
}

/** How many of the space's changes wait to be pushed. */
function waiting(store: LocalStore, space: string): Promise<number> {
  return transact(store.db, ["outbox"], "readonly", (transaction) =>
    result(transaction.objectStore("outbox").index("space").count(space)),
  );
}

/** Replaces the space's versions whose sealing isn't as their page is now. */
async function rewriteVersions(
  context: RewriteContext,
  progress: RewriteProgress,
  space: string,
  save: (next: Partial<RewriteProgress>) => Promise<void>,
): Promise<void> {
  const { store, server } = context;
  const keys = await loadKeys(store);
  const stored = await spaceOf(store, space);
  const sealer = new Sealer(store, keys);
  let after = progress.after;
  let done = progress.done;
  for (;;) {
    const page = await server.allVersions(space, after);
    const replaced: { id: string; page: string; madeAt: number; snapshot: unknown }[] = [];
    for (const version of page.versions) {
      const sealed = isSealedSnapshot(version.snapshot);
      const shouldBe = await sealer.isSealed(stored, "page", version.page);
      if (sealed === shouldBe) continue;
      if (keys === null) throw new Error("key-missing");
      const plain = await openSnapshot(keys, space, version.id, version.page, version.snapshot);
      // One that doesn't open with this key (made with a key reset since) can't be rewritten: it stays.
      if (plain === null) continue;
      const snapshot = shouldBe
        ? await sealSnapshot(keys, space, version.id, version.page, plain, filesIn(plain))
        : plain;
      replaced.push({ id: version.id, page: version.page, madeAt: version.madeAt, snapshot });
    }
    for (let index = 0; index < replaced.length; index += VERSIONS_CHUNK) {
      await server.pushVersions(space, replaced.slice(index, index + VERSIONS_CHUNK), true);
    }
    done += page.versions.length;
    if (page.next === null) return;
    after = page.next;
    await save({ after, done });
  }
}

/** Replaces the space's files whose sealing isn't as their use is now. */
async function rewriteFiles(
  context: RewriteContext,
  progress: RewriteProgress,
  space: string,
  save: (next: Partial<RewriteProgress>) => Promise<void>,
): Promise<void> {
  const { store, server } = context;
  const keys = await loadKeys(store);
  const stored = await spaceOf(store, space);
  const sealer = new Sealer(store, keys);
  let after = progress.after;
  let done = progress.done;
  for (;;) {
    const page = await server.spaceFiles(space, after);
    for (const file of page.files) {
      const sealed = isSealed(file.name);
      const shouldBe = !(await sealer.isPlainFile(stored, file.id));
      if (sealed === shouldBe) continue;
      if (keys === null) throw new Error("key-missing");
      const plain = await openFile(keys, space, file.id, await server.downloadStoredFile(space, file.id));
      if (isSealed(plain.name)) continue;
      await server.uploadFile(space, file.id, shouldBe ? await sealFile(keys, space, file.id, plain) : plain, true);
      done++;
    }
    if (page.next === null) return;
    after = page.next;
    await save({ after, done });
  }
}

async function spaceOf(store: LocalStore, id: string): Promise<StoredSpace> {
  return (
    (await store.spaces()).find((space) => space.id === id) ?? { id, cursor: null, role: "owner", personal: false }
  );
}
