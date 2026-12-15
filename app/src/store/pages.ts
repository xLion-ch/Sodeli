import type { StoredRecord } from "./db";
import { compare, POSITION, positionBetween } from "./position";
import type { LocalStore } from "./store";
import { effectiveParents } from "./tree";
import { forgetVersions } from "./versions";

/**
 * Pages: records of type "page" in a space, in a tree. Each names its parent page (null at the top) and a position
 * among its siblings (position.ts), so creating, moving and reordering change one record each and merge. Deleting
 * moves a page into the trash: `deleted` is true, and its subpages go with it, hidden but unchanged, so restoring it
 * brings them back.
 */
export interface Page {
  id: string;
  space: string;
  title: string;
  parent: string | null;
  position: string;
  deleted: boolean;
  /** When it went into the trash, in milliseconds. */
  deletedAt: number | null;
  /** An emoji, or null for none. */
  icon: string | null;
  /**
   * A cover (a gradient's id or an image's file URL) set before covers went: kept as it is, and no longer shown.
   */
  cover: string | null;
  /** A page of blocks, or a database, whose subpages are its rows (databases.ts). */
  kind: "page" | "database";
  /** Whether its headings show numbers, 1, 1.1, 1.2… (toc.ts's headingNumbers), in the editor and the exports. */
  numberHeadings: boolean;
}

export interface PageNode extends Page {
  children: PageNode[];
}

export const PAGE_TITLE_MAX = 500;
/** An emoji is a few code points: with skin tones and joiners, up to some 30 characters. */
export const PAGE_ICON_MAX = 32;

/** A space's pages, those in the trash included, but not those deleted for good (purgePage). */
export async function listPages(store: LocalStore, space: string): Promise<Page[]> {
  return (await store.list(space, "page")).filter((record) => record.fields.purged !== true).map(toPage);
}

/** One page, or undefined if there's none by that id (yet: it may not have synced), or it's deleted for good. */
export async function getPage(store: LocalStore, space: string, id: string): Promise<Page | undefined> {
  const record = await store.get(space, id);
  return record?.type === "page" && record.fields.purged !== true ? toPage(record) : undefined;
}

function toPage(record: StoredRecord): Page {
  const { title, parent, position, deleted, deletedAt, icon, cover, kind, numberHeadings } = record.fields;
  return {
    id: record.id,
    space: record.space,
    title: typeof title === "string" ? title : "",
    parent: typeof parent === "string" ? parent : null,
    position: typeof position === "string" && POSITION.test(position) ? position : "V",
    deleted: deleted === true,
    deletedAt: typeof deletedAt === "number" ? deletedAt : null,
    icon: typeof icon === "string" && icon !== "" ? icon.slice(0, PAGE_ICON_MAX) : null,
    cover: typeof cover === "string" && cover !== "" ? cover : null,
    kind: kind === "database" ? "database" : "page",
    numberHeadings: numberHeadings === true,
  };
}

/** The pages outside the trash, as a tree: those whose ancestors are all outside it too. */
export function pageTree(pages: Page[]): PageNode[] {
  const parents = effectiveParents(pages);
  const nodes = new Map<string, PageNode>(
    pages.filter((page) => !page.deleted).map((page) => [page.id, { ...page, children: [] }]),
  );
  const roots: PageNode[] = [];
  for (const node of nodes.values()) {
    const parent = parents.get(node.id) ?? null;
    if (parent === null) roots.push(node);
    else nodes.get(parent)?.children.push(node);
  }
  const sort = (list: PageNode[]) => {
    list.sort(compare);
    for (const node of list) sort(node.children);
  };
  sort(roots);
  return roots;
}

/** The tree as the sidebar shows it: without databases' rows, which open from the databases' views. */
export function withoutRows(tree: PageNode[]): PageNode[] {
  return tree.map((node) =>
    node.kind === "database" ? { ...node, children: [] } : { ...node, children: withoutRows(node.children) },
  );
}

/** A page in a tree, which pages in the trash aren't in, nor their subpages. */
export function findNode(nodes: PageNode[], id: string): PageNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNode(node.children, id);
    if (found) return found;
  }
  return undefined;
}

/** The pages in the trash: those deleted themselves, latest first. Their subpages come back with them. */
export function trashedPages(pages: Page[]): Page[] {
  return pages.filter((page) => page.deleted).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

/** Whether `id` is `ancestor` or below it, in the tree as shown. */
export function isWithin(pages: Page[], id: string, ancestor: string): boolean {
  const parents = effectiveParents(pages);
  for (let current: string | null = id; current !== null; current = parents.get(current) ?? null) {
    if (current === ancestor) return true;
  }
  return false;
}

/** Whether the page or any of its ancestors is in the trash. */
export function isTrashed(pages: Page[], id: string): boolean {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const parents = effectiveParents(pages);
  for (let current: string | null = id; current !== null; current = parents.get(current) ?? null) {
    if (byId.get(current)?.deleted) return true;
  }
  return false;
}

/** The position after the last of a parent's children outside the trash. */
function endOf(pages: Page[], parent: string | null): string {
  const parents = effectiveParents(pages);
  const siblings = pages.filter((page) => !page.deleted && (parents.get(page.id) ?? null) === parent).sort(compare);
  return positionBetween(siblings.at(-1)?.position ?? null, null);
}

/** Creates an untitled page at the end of `parent`'s subpages, and answers its id. */
export async function createPage(store: LocalStore, space: string, parent: string | null): Promise<string> {
  const pages = await listPages(store, space);
  return store.create(space, "page", { title: "", parent, position: endOf(pages, parent) });
}

export async function renamePage(store: LocalStore, space: string, id: string, title: string): Promise<void> {
  await store.write(space, id, "page", { title: title.slice(0, PAGE_TITLE_MAX) });
}

/** Sets the page's icon, an emoji, or removes it (null). */
export async function setPageIcon(store: LocalStore, space: string, id: string, icon: string | null): Promise<void> {
  await store.write(space, id, "page", { icon: icon === null ? null : icon.slice(0, PAGE_ICON_MAX) });
}

/** Numbers the page's headings, or stops (Page's numberHeadings). */
export async function setNumberHeadings(store: LocalStore, space: string, id: string, on: boolean): Promise<void> {
  await store.write(space, id, "page", { numberHeadings: on });
}

/**
 * Moves a page under `parent`, between the siblings `before` and `after` (ids, either null for the start or the end).
 * Refuses to move a page into itself or below it.
 */
export async function movePage(
  store: LocalStore,
  space: string,
  id: string,
  parent: string | null,
  before: string | null,
  after: string | null,
): Promise<void> {
  const pages = await listPages(store, space);
  if (parent !== null && isWithin(pages, parent, id)) return;
  // A database's subpages are its rows, which move only within it.
  const target = parent !== null ? pages.find((page) => page.id === parent) : undefined;
  if (target?.kind === "database") return;
  const byId = new Map(pages.map((page) => [page.id, page]));
  const low = before !== null ? (byId.get(before) ?? null) : null;
  const high = after !== null ? (byId.get(after) ?? null) : null;
  // Two siblings at the same position (picked by two devices) have no room between them: then go after the higher.
  const position =
    low && high && low.position >= high.position
      ? positionBetween(high.position, null)
      : positionBetween(low?.position ?? null, high?.position ?? null);
  await store.write(space, id, "page", { parent, position });
}

/** Moves a page to the end of `parent`'s subpages (null: the top of the space), with movePage's refusals. */
export async function movePageToEnd(
  store: LocalStore,
  space: string,
  id: string,
  parent: string | null,
): Promise<void> {
  const pages = await listPages(store, space);
  if (parent !== null && isWithin(pages, parent, id)) return;
  if (parent !== null && pages.find((page) => page.id === parent)?.kind === "database") return;
  const position = endOf(
    pages.filter((page) => page.id !== id),
    parent,
  );
  await store.write(space, id, "page", { parent, position });
}

/** Moves a page, with its subpages, into the trash. */
export async function trashPage(store: LocalStore, space: string, id: string): Promise<void> {
  await store.write(space, id, "page", { deleted: true, deletedAt: store.now() });
}

/**
 * Brings a page back from the trash, with its subpages, to where it was; to the top of the tree if where it was is
 * in the trash too, or gone.
 */
export async function restorePage(store: LocalStore, space: string, id: string): Promise<void> {
  const pages = await listPages(store, space);
  const page = pages.find((candidate) => candidate.id === id);
  if (!page) return;
  const parentGone =
    page.parent !== null && (!pages.some((candidate) => candidate.id === page.parent) || isTrashed(pages, page.parent));
  await store.write(
    space,
    id,
    "page",
    parentGone ? { deleted: false, parent: null, position: endOf(pages, null) } : { deleted: false },
  );
}

/**
 * Deletes a page in the trash for good, with everything under it: its subpages, a database's rows, properties, views
 * and calendars. The operation log keeps records, so each is marked `purged`, which hides it everywhere, and emptied:
 * pages lose their title, icon, cover and cells, blocks their content and props and are deleted, so that files nothing
 * else uses go into the file trash. The server deletes their versions as it takes this in, and this device forgets its own.
 */
export async function purgePage(store: LocalStore, space: string, id: string): Promise<void> {
  const records = await store.list(space, "page");
  const pages = records.map(toPage);
  const gone = new Set(pages.filter((page) => isWithin(pages, page.id, id)).map((page) => page.id));
  if (!gone.has(id)) return;
  const writes: { record: string; type: string; set: Record<string, unknown> }[] = [];
  for (const record of records) {
    if (!gone.has(record.id)) continue;
    const cells = Object.keys(record.fields).filter((field) => field.startsWith("v_"));
    writes.push({
      record: record.id,
      type: "page",
      set: {
        purged: true,
        deleted: true,
        title: "",
        icon: null,
        cover: null,
        ...Object.fromEntries(cells.map((field) => [field, null])),
      },
    });
  }
  for (const block of await store.list(space, "block")) {
    if (typeof block.fields.page === "string" && gone.has(block.fields.page)) {
      writes.push({ record: block.id, type: "block", set: { deleted: true, content: null, props: {}, links: [] } });
    }
  }
  for (const type of ["property", "view", "calendar"]) {
    for (const record of await store.list(space, type)) {
      if (typeof record.fields.database === "string" && gone.has(record.fields.database) && !record.fields.deleted) {
        writes.push({ record: record.id, type, set: { deleted: true } });
      }
    }
  }
  await store.writeMany(space, writes);
  await forgetVersions(store, space, [...gone]);
}

/**
 * A page's own subpages, databases included, outside the trash and in the sidebar's order. None for a database, whose
 * subpages are its rows.
 */
export async function subpagesOf(store: LocalStore, space: string, page: string): Promise<Page[]> {
  const pages = await listPages(store, space);
  if (pages.find((candidate) => candidate.id === page)?.kind === "database") return [];
  const parents = effectiveParents(pages);
  return pages.filter((candidate) => !candidate.deleted && parents.get(candidate.id) === page).sort(compare);
}

/**
 * The pages that link to a page: those with a block outside the trash that links to it, by their title. Not the page
 * itself, and not pages in the trash.
 */
export async function linkingPages(store: LocalStore, space: string, page: string): Promise<Page[]> {
  const blocks = (await store.linkingTo(page)).filter(
    (record) => record.space === space && record.type === "block" && record.fields.deleted !== true,
  );
  const sources = new Set(blocks.map((record) => record.fields.page).filter((id) => typeof id === "string"));
  sources.delete(page);
  if (sources.size === 0) return [];
  const pages = await listPages(store, space);
  return pages
    .filter((candidate) => sources.has(candidate.id) && !isTrashed(pages, candidate.id))
    .sort((a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1));
}
