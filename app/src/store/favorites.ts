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
 * The favourite pages, in the order they were starred: those on the device, outside the trash, each with its subpages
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
