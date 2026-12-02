import { loadAccountEncryption, loadKeys } from "../../crypto/keyStore";
import { startRewrite } from "../../crypto/rewrite";
import { Sealer } from "../../crypto/sealer";
import { isPlainValue } from "../../store/derived";
import type { LocalStore } from "../../store/store";
import type { Syncer } from "../../store/syncer";
import { rewriteContext } from "./useEncryption";

/**
 * Sharing what's encrypted: a link to a page, a database as a calendar, a space with another member.
 * Each asks first, then rewrites what it shares in plaintext, and only then shares it; and, once it's no longer
 * shared, offers to encrypt it again.
 */

/** Whether the page is sealed on the server: its space is encrypted, and it isn't plain. */
export async function isPageSealed(store: LocalStore, space: string, page: string): Promise<boolean> {
  const stored = (await store.spaces()).find((candidate) => candidate.id === space);
  return stored !== undefined && (await new Sealer(store, null).isSealed(stored, "page", page));
}

/** Whether the space is encrypted. */
export async function isSpaceEncrypted(store: LocalStore, space: string): Promise<boolean> {
  return (await store.spaces()).find((candidate) => candidate.id === space)?.encrypted === true;
}

/** Rewrites the page and its subpages in plaintext, and answers once it's done. Throws without the key here. */
export async function makePagePlain(store: LocalStore, syncer: Syncer, space: string, page: string): Promise<void> {
  if ((await loadKeys(store)) === null) throw new Error("key-missing");
  await startRewrite(rewriteContext(store, syncer), { kind: "share-page", space, page });
}

/** Rewrites the space in plaintext, unmarked, for another member, and answers once it's done. */
export async function makeSpacePlain(store: LocalStore, syncer: Syncer, space: string): Promise<void> {
  if ((await loadKeys(store)) === null) throw new Error("key-missing");
  await startRewrite(rewriteContext(store, syncer), { kind: "share-space", space });
}

/**
 * Whether the page could be encrypted again, its link or calendar gone: its space is encrypted, it's plain, but not
 * for a page above it, and no calendar shows a database of its subtree.
 */
export async function canSealAgain(
  store: LocalStore,
  space: string,
  page: string,
  stillShared: boolean,
): Promise<boolean> {
  if (stillShared || !(await isSpaceEncrypted(store, space))) return false;
  const record = await store.get(space, page);
  if (!isPlainValue(record?.fields.plain)) return false;
  const parent = typeof record?.fields.parent === "string" ? await store.get(space, record.fields.parent) : undefined;
  if (isPlainValue(parent?.fields.plain)) return false;
  const calendars = (await store.list(space, "calendar")).filter((calendar) => calendar.fields.deleted !== true);
  if (calendars.length === 0) return true;
  const pages = await store.list(space, "page");
  const under = new Set([page]);
  for (let grew = true; grew;) {
    grew = false;
    for (const candidate of pages) {
      if (!under.has(candidate.id) && under.has(candidate.fields.parent as string)) {
        under.add(candidate.id);
        grew = true;
      }
    }
  }
  return !calendars.some((calendar) => under.has(calendar.fields.database as string));
}

/** Seals the page and its subpages again. */
export function sealPageAgain(store: LocalStore, syncer: Syncer, space: string, page: string): Promise<void> {
  return startRewrite(rewriteContext(store, syncer), { kind: "seal-page", space, page });
}

/** Seals the space again, once the account is its only member. */
export function sealSpaceAgain(store: LocalStore, syncer: Syncer, space: string): Promise<void> {
  return startRewrite(rewriteContext(store, syncer), { kind: "seal-space", space });
}

export type LockReason = "encrypted" | "off" | "shared" | "link" | "calendar";

/**
 * Why a page is stored as it is on the server: encrypted, or not, as encryption is off, its space is
 * shared, it (or a page above it) is shared by link, or it's of a database shown as a calendar.
 */
export async function lockReason(store: LocalStore, space: string, page: string): Promise<LockReason> {
  if ((await loadAccountEncryption(store)).state === "off") return "off";
  const stored = (await store.spaces()).find((candidate) => candidate.id === space);
  if (stored?.encrypted !== true) return "shared";
  if (await new Sealer(store, null).isSealed(stored, "page", page)) return "encrypted";
  const calendars = new Set(
    (await store.list(space, "calendar"))
      .filter((calendar) => calendar.fields.deleted !== true)
      .map((calendar) => calendar.fields.database),
  );
  const seen = new Set<string>();
  for (let id: unknown = page; typeof id === "string" && !seen.has(id);) {
    seen.add(id);
    const record = await store.get(space, id);
    if (!isPlainValue(record?.fields.plain)) break;
    if (calendars.has(id)) return "calendar";
    id = record?.fields.parent;
  }
  return "link";
}
