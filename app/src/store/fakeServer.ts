import type { BackupVersion, EncryptionState, Space, WireChange } from "../api/client";
import { ApiError, OfflineError } from "../api/client";
import { isSealed } from "../crypto/cipher";
import { isSealedField } from "../crypto/records";
import type { FileBody } from "../crypto/files";
import type { RewriteServer } from "../crypto/rewrite";
import { MAX_AHEAD_MS, parse } from "./hlc";
import { apply } from "./merge";
import type { StoredRecord } from "./db";
import type { RecordsPage, SyncServer } from "./sync";

/**
 * The server's sync in memory, for the tests: what server/src/Sync/Changes.php does, minus the database. It numbers
 * each space's changes, takes each change once, and can be taken offline, or made to lose its answer after storing a
 * push, as a dropped connection would.
 */
export class FakeServer implements SyncServer, RewriteServer {
  /** Every change, numbered in the order it was stored. */
  readonly log: { seq: number; space: string; change: WireChange }[] = [];
  offline = false;
  /** Store the next push, then fail as if its answer got lost. */
  loseNextAnswer = false;
  pushes = 0;
  pulls = 0;
  recordPulls = 0;
  time = Date.now();
  /** The account's spaces, with their roles. A push to a new one makes it. */
  readonly members = new Map<string, Space>();
  /** Spaces that exist, but aren't the account's: others', or ones it left or was taken out of. */
  readonly others = new Set<string>();
  /** At most this many changes per page of a pull. */
  pageSize = 500;
  /** The account's encryption, as Account\Encryption keeps it. */
  encryption: EncryptionState = { state: "off", salt: null, check: null };
  /** Per space, the pages that have a link (ShareLinks::linkedPages()). */
  readonly links = new Map<string, string[]>();
  /** Per space, the last change compacted away (Changes::compact()). */
  readonly compacted = new Map<string, number>();

  constructor(personal = "personal") {
    this.members.set(personal, { id: personal, role: "owner", personal: true });
  }

  /** What config.php says, as GET /api/config answers. */
  serverConfig: unknown = { files: { blocks: ["image", "video", "audio", "file"] } };

  config(): Promise<unknown> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    return Promise.resolve(structuredClone(this.serverConfig));
  }

  spaces(): Promise<{ spaces: Space[]; encryption: EncryptionState }> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    return Promise.resolve({ spaces: structuredClone([...this.members.values()]), encryption: { ...this.encryption } });
  }

  /** Turns the account's encryption on, as POST /api/encryption/start: its own spaces are encrypted at once. */
  startEncryption(salt: string, check: string): void {
    this.encryption = { state: "enabling", salt, check };
    for (const space of this.members.values()) if (space.role === "owner") space.encrypted = true;
  }

  finishEncryption(): Promise<EncryptionState> {
    if (this.encryption.state === "enabling") this.encryption = { ...this.encryption, state: "on" };
    else if (this.encryption.state === "disabling") this.encryption = { state: "off", salt: null, check: null };
    return Promise.resolve({ ...this.encryption });
  }

  markSpace(space: string, encrypted: boolean): Promise<{ encrypted: boolean }> {
    const member = this.members.get(space);
    if (!member || member.role !== "owner") return Promise.reject(new ApiError(409, "state"));
    member.encrypted = encrypted;
    return Promise.resolve({ encrypted });
  }

  linkedPages(space: string): Promise<string[]> {
    return Promise.resolve([...(this.links.get(space) ?? [])]);
  }

  compactSpace(space: string): Promise<{ cursor: number }> {
    const cursor = this.cursor(space);
    this.compacted.set(space, cursor);
    // The changes go; the records, merged from them, stay (recordsOf()).
    this.kept.set(space, this.recordsOf(space));
    for (let index = this.log.length - 1; index >= 0; index--)
      if (this.log[index]!.space === space) this.log.splice(index, 1);
    return Promise.resolve({ cursor });
  }

  /** The records of compacted spaces, as they were then: their changes are gone. */
  private readonly kept = new Map<string, Map<string, StoredRecord>>();
  private seq = 0;

  private cursor(space: string): number {
    return Math.max(this.log.filter((entry) => entry.space === space).at(-1)?.seq ?? 0, this.compacted.get(space) ?? 0);
  }

  private recordsOf(space: string): Map<string, StoredRecord> {
    const records = new Map(
      [...(this.kept.get(space) ?? new Map<string, StoredRecord>())].map(([id, record]) => [
        id,
        structuredClone(record),
      ]),
    );
    for (const entry of this.log) {
      if (entry.space !== space) continue;
      const merged = apply(records.get(entry.change.record), { ...entry.change, space });
      if (merged) records.set(merged.id, merged);
    }
    return records;
  }

  /** What Sync\Encryption refuses: plaintext where an encrypted space seals, but under plain pages. */
  private refusal(space: string, changes: WireChange[]): string | null {
    if (this.members.get(space)?.encrypted !== true) return null;
    const records = this.recordsOf(space);
    for (const change of changes) {
      const known = records.get(change.record);
      const type = known?.type ?? change.type;
      const fields = { ...known?.fields, ...change.set };
      records.set(change.record, { id: change.record, space, type, fields, stamps: {} });
      const owner =
        type === "page"
          ? change.record
          : type === "block"
            ? fields.page
            : ["property", "view", "calendar"].includes(type)
              ? fields.database
              : null;
      const page = typeof owner === "string" ? records.get(owner) : undefined;
      const plain =
        page !== undefined &&
        page.fields.plain !== undefined &&
        page.fields.plain !== null &&
        page.fields.plain !== false;
      if (type === "calendar" && !plain && fields.deleted !== true) return "encrypted";
      if (plain) continue;
      for (const [field, value] of Object.entries(change.set)) {
        if (isSealedField(type, field) && !isSealed(value)) return "key-required";
      }
    }
    return null;
  }

  push(space: string, changes: WireChange[]): Promise<{ stored: number; now: number }> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    this.pushes++;
    const ahead = changes.findIndex((change) => parse(change.hlc).wall > this.time + MAX_AHEAD_MS);
    if (ahead >= 0) return Promise.reject(new ApiError(409, "stamp-ahead", `changes.${ahead}`, this.time));
    const member = this.members.get(space);
    if (!member && this.others.has(space)) return Promise.reject(new ApiError(404, "not-found"));
    if (member?.role === "reader") return Promise.reject(new ApiError(403, "read-only"));
    if (member?.role === "editor" && changes.some((change) => change.type === "space"))
      return Promise.reject(new ApiError(403, "not-owner"));
    if (!member) {
      const encrypted = this.encryption.state === "enabling" || this.encryption.state === "on";
      this.members.set(space, { id: space, role: "owner", personal: false, encrypted });
    }
    const refusal = this.refusal(space, changes);
    if (refusal !== null) return Promise.reject(new ApiError(409, refusal));
    let stored = 0;
    for (const change of changes) {
      if (this.log.some((entry) => entry.space === space && entry.change.id === change.id)) continue;
      this.log.push({ seq: ++this.seq, space, change: structuredClone(change) });
      stored++;
    }
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      return Promise.reject(new OfflineError("connection lost"));
    }
    return Promise.resolve({ stored, now: this.time });
  }

  /** The versions uploaded, by space and id. */
  readonly versions = new Map<string, { id: string; page: string; madeAt: number; snapshot: unknown }>();

  pushVersions(
    space: string,
    versions: { id: string; page: string; madeAt: number; snapshot: unknown }[],
    replace = false,
  ): Promise<{ stored: number }> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    if (!this.members.has(space)) return Promise.reject(new ApiError(404, "not-found"));
    if (this.members.get(space)?.role === "reader") return Promise.reject(new ApiError(403, "read-only"));
    let stored = 0;
    for (const version of versions) {
      if (this.versions.has(`${space}/${version.id}`) !== replace) continue;
      this.versions.set(`${space}/${version.id}`, structuredClone(version));
      stored++;
    }
    return Promise.resolve({ stored });
  }

  /** The files uploaded, by space and id. */
  readonly files = new Map<string, { name: string; type: string; blob: Blob }>();
  /** Files larger than this are refused, as too large. */
  maxFileBytes = Infinity;
  /** How many bytes of files it still takes, as the account's or the server's total allows. */
  room = Infinity;

  uploadFile(
    space: string,
    id: string,
    file: { name: string; type: string; blob: Blob },
    replace = false,
  ): Promise<{ stored: boolean }> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    if (!this.members.has(space)) return Promise.reject(new ApiError(404, "not-found"));
    if (this.members.get(space)?.role === "reader") return Promise.reject(new ApiError(403, "read-only"));
    if (replace) {
      if (!this.files.has(`${space}/${id}`)) return Promise.reject(new ApiError(404, "not-found"));
      this.files.set(`${space}/${id}`, { name: file.name, type: file.type, blob: file.blob });
      return Promise.resolve({ stored: true });
    }
    if (this.files.has(`${space}/${id}`)) return Promise.resolve({ stored: false });
    if (file.blob.size > this.maxFileBytes) return Promise.reject(new ApiError(413, "too-large"));
    if (file.blob.size > this.room) return Promise.reject(new ApiError(413, "no-room", "account"));
    this.room -= file.blob.size;
    this.files.set(`${space}/${id}`, { name: file.name, type: file.type, blob: file.blob });
    return Promise.resolve({ stored: true });
  }

  downloadFile(space: string, id: string): Promise<{ blob: Blob; type: string; name: string }> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    const file = this.files.get(`${space}/${id}`);
    if (!this.members.has(space) || !file) return Promise.reject(new ApiError(404, "not-found"));
    return Promise.resolve({ blob: file.blob, type: file.type, name: file.name });
  }

  pull(
    space: string,
    after: number,
  ): Promise<{ changes: WireChange[]; cursor: number; more: boolean; now: number; reset?: boolean }> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    if (!this.members.has(space)) return Promise.reject(new ApiError(404, "not-found"));
    this.pulls++;
    if (after < (this.compacted.get(space) ?? 0)) {
      return Promise.resolve({ changes: [], cursor: after, more: false, now: this.time, reset: true });
    }
    const all = this.log.filter((entry) => entry.space === space && entry.seq > after);
    const page = all.slice(0, this.pageSize);
    return Promise.resolve({
      changes: page.map((entry) => structuredClone(entry.change)),
      cursor: page.at(-1)?.seq ?? after,
      more: all.length > page.length,
      now: this.time,
    });
  }

  /** The records as they are now, merged from the log as Changes.php keeps them, in pages by id. */
  records(space: string, after: string | null): Promise<RecordsPage> {
    if (this.offline) return Promise.reject(new OfflineError("offline"));
    if (!this.members.has(space)) return Promise.reject(new ApiError(404, "not-found"));
    this.recordPulls++;
    const records = this.recordsOf(space);
    const sorted = [...records.values()]
      .filter((r) => after === null || r.id > after)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const page = sorted.slice(0, this.pageSize);
    const cursor = this.cursor(space);
    return Promise.resolve({
      records: page.map(({ id, type, fields, stamps }) => structuredClone({ id, type, fields, stamps })),
      next: sorted.length > page.length ? page.at(-1)!.id : null,
      ...(after === null ? { cursor } : {}),
      now: this.time,
    });
  }

  allVersions(space: string, after: string | null): Promise<{ versions: BackupVersion[]; next: string | null }> {
    const versions = [...this.versions.entries()]
      .filter(([key]) => key.startsWith(`${space}/`))
      .map(([, version]) => ({ ...structuredClone(version), author: null, device: null }))
      .filter((version) => after === null || version.id > after)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return Promise.resolve({ versions, next: null });
  }

  spaceFiles(
    space: string,
    after: string | null,
  ): Promise<{ files: { id: string; name: string; type: string; size: number }[]; next: string | null }> {
    const files = [...this.files.entries()]
      .filter(([key]) => key.startsWith(`${space}/`))
      .map(([key, file]) => ({
        id: key.slice(space.length + 1),
        name: file.name,
        type: file.type,
        size: file.blob.size,
      }))
      .filter((file) => after === null || file.id > after)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return Promise.resolve({ files, next: null });
  }

  downloadStoredFile(space: string, id: string): Promise<FileBody> {
    return this.downloadFile(space, id);
  }

  /** Takes the account out of a space, as its owner would, or as it leaves. */
  remove(space: string): void {
    this.members.delete(space);
    this.others.add(space);
  }

  /** The ids of the changes the space has, in order. */
  ids(space: string): string[] {
    return this.log.filter((entry) => entry.space === space).map((entry) => entry.change.id);
  }
}
