import { findNode, listPages, type PageNode, pageTree, withoutRows } from "./pages";
import { compare, POSITION, positionBetween } from "./position";
import type { StoredRecord } from "./db";
import type { LocalStore } from "./store";

/**
 * Favourites: the account's own, across its spaces. Each is a record of type "favorite" in the account's personal
 * space, which no one else reads, and so syncs to its devices alone. It names the page and its space; its id comes
 * from both, so that starring a page on two devices makes one favourite. Its position (position.ts) orders them.
 * Taking a page out of them sets `deleted`.
 */
const TYPE = "favorite";

/** A favourite's id, which names it to moveFavorite. */
export function favoriteKey(space: string, page: string): string {
  return recordId(space, page);
}

function recordId(space: string, page: string): string {
  return `f_${space}_${page}`;
}

/** The account's personal space, once the device knows it (from its first sync). */
export async function personalSpace(store: LocalStore): Promise<string | null> {
  return (await store.spaces()).find((space) => space.personal)?.id ?? null;
}

/** Whether a page is among the favourites. */
export async function isFavorite(store: LocalStore, space: string, page: string): Promise<boolean> {
  const personal = await personalSpace(store);
  if (personal === null) return false;
  const record = await store.get(personal, recordId(space, page));
  return record !== undefined && record.fields.deleted !== true;
}

/** The pages of a space that are among the favourites; null while the device doesn't know where they go. */
export async function favoritePages(store: LocalStore, space: string): Promise<Set<string> | null> {
  const personal = await personalSpace(store);
  if (personal === null) return null;
  return new Set(
    (await favorites(store, personal)).filter((favorite) => favorite.space === space).map((favorite) => favorite.page),
  );
}

/** Puts a page into the favourites, last, or takes it out. False while the device doesn't know where they go. */
export async function setFavorite(store: LocalStore, space: string, page: string, favorite: boolean): Promise<boolean> {
  const personal = await personalSpace(store);
  if (personal === null) return false;
  if (!favorite) {
    await store.write(personal, recordId(space, page), TYPE, { deleted: true });
    return true;
  }
  const last = (await favorites(store, personal)).at(-1)?.position ?? null;
  await store.write(personal, recordId(space, page), TYPE, {
    space,
    page,
    position: positionBetween(last, null),
    deleted: false,
  });
  return true;
}

/**
 * Moves a favourite (by favoriteKey) between two others, `before` and `after` (null for the start or the end), as
 * the sidebar's dragging and its menu's moving give them.
 */
export async function moveFavorite(
  store: LocalStore,
  key: string,
  before: string | null,
  after: string | null,
): Promise<void> {
  const personal = await personalSpace(store);
  if (personal === null) return;
  const list = await favorites(store, personal);
  const positionOf = (id: string | null) => list.find((favorite) => favorite.id === id)?.position ?? null;
  const low = positionOf(before);
  const high = positionOf(after);
  const position =
    low !== null && high !== null && low >= high ? positionBetween(high, null) : positionBetween(low, high);
  await store.write(personal, key, TYPE, { position });
}

interface Favorite {
  id: string;
  space: string;
  page: string;
  position: string;
}

/** The favourites' records, in order. */
async function favorites(store: LocalStore, personal: string): Promise<Favorite[]> {
  return (await store.list(personal, TYPE))
    .filter((record) => record.fields.deleted !== true)
    .map(toFavorite)
    .filter((favorite) => favorite !== null)
    .sort(compare);
}

function toFavorite(record: StoredRecord): Favorite | null {
  const { space, page, position } = record.fields;
  if (typeof space !== "string" || typeof page !== "string") return null;
  return {
    id: record.id,
    space,
    page,
    position: typeof position === "string" && POSITION.test(position) ? position : "V",
  };
}

/**
 * The favourite pages, in their order (as starred, last, unless moved): those on the device, outside the trash, each with its subpages
 * as the sidebar's tree has them (a database without its rows).
 */
export async function listFavorites(store: LocalStore): Promise<PageNode[]> {
  const personal = await personalSpace(store);
  if (personal === null) return [];
  const records = await favorites(store, personal);
  const known = new Set((await store.spaces()).map((space) => space.id));
  const treeOf = new Map<string, Promise<PageNode[]>>();
  const nodes = await Promise.all(
    records.map(async ({ space, page }) => {
      if (!known.has(space)) return null;
      if (!treeOf.has(space))
        treeOf.set(
          space,
          listPages(store, space).then((pages) => withoutRows(pageTree(pages))),
        );
      return findNode(await treeOf.get(space)!, page) ?? null;
    }),
  );
  return nodes.filter((node) => node !== null);
}
