import { inlineItems } from "./tableContent";
import type { StoredRecord } from "./db";
import { remindAtOf } from "./due";
import { compare, POSITION, positionsBetween } from "./position";
import type { LocalStore } from "./store";
import { effectiveParents } from "./tree";

/**
 * A page's content: one record of type "block" per block, so that edits to different blocks always merge. A block
 * names its page, its parent block (null at the top) and its position among its siblings (position.ts), and holds
 * its kind (paragraph, heading…), its props (level, checked…) and its content (the inline text with its styles), each
 * a field of its own, and the pages its content links to (`links`, indexed), for the pages that link here, and when
 * a task reminds of itself (`remindAt`, store/due.ts), for the server. Removing a
 * block sets `deleted`, like everything else.
 *
 * The editor works on a whole document; this turns the records into one, and an edited document back into changes,
 * only for what differs: a block typed into changes its content, a block moved its parent and position.
 */

/** A block as the editor has it, nested. Kind, props and content are the editor's, kept as they are (JSON). */
export interface EditorBlock {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content?: unknown;
  children: EditorBlock[];
}

/** What's stored of each block, by id: the state the next document is compared with. */
export type BlockState = Map<string, StoredBlock>;

export interface StoredBlock {
  parent: string | null;
  position: string;
  kind: string;
  props: Record<string, unknown>;
  content: unknown;
}

/** The page's blocks as stored, deleted ones left out. */
export async function loadBlocks(store: LocalStore, space: string, page: string): Promise<BlockState> {
  return toState(await store.listOfPage(space, page));
}

export function toState(records: StoredRecord[]): BlockState {
  const state: BlockState = new Map();
  for (const record of records) {
    if (record.type !== "block" || record.fields.deleted === true) continue;
    const { parent, position, kind, props, content } = record.fields;
    state.set(record.id, {
      parent: typeof parent === "string" ? parent : null,
      position: typeof position === "string" && POSITION.test(position) ? position : "V",
      kind: typeof kind === "string" ? kind : "paragraph",
      props: typeof props === "object" && props !== null ? (props as Record<string, unknown>) : {},
      content: content ?? null,
    });
  }
  return state;
}

/**
 * The document the stored blocks make: children under their parents, in order. A block whose parent is gone (deleted,
 * or not synced yet) goes to the top; so does one of a cycle, as for pages (tree.ts).
 */
export function toDocument(state: BlockState): EditorBlock[] {
  const parents = effectiveParents([...state].map(([id, block]) => ({ id, parent: block.parent })));
  const nodes = new Map<string, EditorBlock & { position: string }>();
  for (const [id, block] of state) {
    nodes.set(id, {
      id,
      type: block.kind,
      props: block.props,
      ...(block.content !== null ? { content: block.content } : {}),
      children: [],
      position: block.position,
    });
  }
  const roots: (EditorBlock & { position: string })[] = [];
  const children = new Map<string, (EditorBlock & { position: string })[]>();
  for (const node of nodes.values()) {
    const parent = parents.get(node.id) ?? null;
    if (parent === null) roots.push(node);
    else children.set(parent, [...(children.get(parent) ?? []), node]);
  }
  const build = (list: (EditorBlock & { position: string })[]): EditorBlock[] =>
    list.sort(compare).map(({ id, type, props, content }) => ({
      id,
      type,
      props,
      ...(content !== undefined ? { content } : {}),
      children: build(children.get(id) ?? []),
    }));
  return build(roots);
}

/** A change to one block record. */
export interface BlockWrite {
  record: string;
  set: Record<string, unknown>;
}

/**
 * The changes that turn the stored blocks into the document, and the state after them. New blocks are written whole;
 * known ones only with the fields that differ; blocks no longer in the document are deleted.
 */
export function diff(
  page: string,
  before: BlockState,
  document: EditorBlock[],
): { writes: BlockWrite[]; after: BlockState } {
  const writes: BlockWrite[] = [];
  const after: BlockState = new Map();

  const visit = (siblings: EditorBlock[], parent: string | null) => {
    const positions = placeSiblings(siblings, parent, before);
    siblings.forEach((block, index) => {
      const next: StoredBlock = {
        parent,
        position: positions[index]!,
        kind: block.type,
        props: block.props,
        content: block.content ?? null,
      };
      after.set(block.id, next);
      const old = before.get(block.id);
      if (!old) {
        const remindAt = remindAtOf(next);
        writes.push({
          record: block.id,
          set: { page, ...next, links: linksOf(next), ...(remindAt === null ? {} : { remindAt }), deleted: false },
        });
      } else {
        const set: Record<string, unknown> = {};
        if (old.parent !== next.parent) set.parent = next.parent;
        if (old.position !== next.position) set.position = next.position;
        if (old.kind !== next.kind) set.kind = next.kind;
        if (!same(old.props, next.props)) set.props = next.props;
        if (!same(old.content, next.content)) set.content = next.content;
        // The pages it links to change with what holds them, in the same change, so that they always agree.
        if ("kind" in set || "content" in set || ("props" in set && next.kind === "linkToPage"))
          set.links = linksOf(next);
        // A task's reminder (store/due.ts), for the server to send.
        if ("kind" in set || "content" in set || "props" in set) {
          const remindAt = remindAtOf(next);
          if (remindAt !== remindAtOf(old)) set.remindAt = remindAt;
        }
        if (Object.keys(set).length > 0) writes.push({ record: block.id, set });
      }
      visit(block.children, block.id);
    });
  };
  visit(document, null);

  for (const id of before.keys()) {
    if (!after.has(id)) writes.push({ record: id, set: { deleted: true } });
  }
  return { writes, after };
}

/**
 * Positions for siblings in the document's order, changing as few as can be: the longest run of blocks that were
 * already under this parent in this order keep theirs, and the others get new ones between their neighbours.
 */
function placeSiblings(siblings: EditorBlock[], parent: string | null, before: BlockState): string[] {
  const known = siblings.map((block) => {
    const old = before.get(block.id);
    return old && old.parent === parent ? old.position : null;
  });
  const keep = longestIncreasing(known);
  const positions: string[] = new Array<string>(siblings.length);
  let index = 0;
  let previous: string | null = null;
  while (index < siblings.length) {
    if (keep.has(index)) {
      previous = known[index]!;
      positions[index] = previous;
      index++;
      continue;
    }
    // A run of blocks to place, up to the next kept one.
    let end = index;
    while (end < siblings.length && !keep.has(end)) end++;
    const next = end < siblings.length ? known[end]! : null;
    const placed = positionsBetween(previous, next, end - index);
    for (let i = index; i < end; i++) positions[i] = placed[i - index]!;
    previous = placed.at(-1) ?? previous;
    index = end;
  }
  return positions;
}

/** The indexes of a longest strictly increasing subsequence of the positions that aren't null. */
function longestIncreasing(positions: (string | null)[]): Set<number> {
  // Patience sorting: tails[k] is the index ending the best run of length k + 1 found so far.
  const tails: number[] = [];
  const previous = new Map<number, number>();
  positions.forEach((position, index) => {
    if (position === null) return;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (positions[tails[middle]!]! < position) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous.set(index, tails[low - 1]!);
    tails[low] = index;
  });
  const kept = new Set<number>();
  for (let index = tails.at(-1); index !== undefined; index = previous.get(index)) kept.add(index);
  return kept;
}

/** The pages a block links to: a link-to-page block's page, or those its content links to. */
export function linksOf(block: Pick<StoredBlock, "kind" | "props" | "content">): string[] {
  if (block.kind === "linkToPage") {
    const page = (block.props as { page?: unknown } | null)?.page;
    return typeof page === "string" && page !== "" ? [page] : [];
  }
  return linksIn(block.content);
}

/** The pages a block's content links to, each once, in order. */
export function linksIn(content: unknown): string[] {
  const pages = inlineItems(content)
    .filter((item): item is { type: "pageLink"; props: { page: string } } => {
      const props = (item as { props?: { page?: unknown } } | null)?.props;
      return (item as { type?: unknown } | null)?.type === "pageLink" && typeof props?.page === "string";
    })
    .map((item) => item.props.page)
    .filter((page) => page !== "");
  return [...new Set(pages)];
}

/** Whether two JSON values are equal. */
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Saves the changes that make the stored blocks the document, in one transaction, and answers the new state. */
export async function saveDocument(
  store: LocalStore,
  space: string,
  page: string,
  before: BlockState,
  document: EditorBlock[],
): Promise<BlockState> {
  const { writes, after } = diff(page, before, document);
  await store.writeMany(space, [
    ...writes.map(({ record, set }) => ({ record, type: "block", set })),
    ...(await databaseWrites(store, space, page, before, after)),
  ]);
  return after;
}

/** The databases a page's blocks show inline, by id. */
function inlineDatabases(state: BlockState): Set<string> {
  const databases = new Set<string>();
  for (const block of state.values()) {
    const database = block.kind === "database" ? (block.props as { database?: unknown } | null)?.database : null;
    if (typeof database === "string" && database !== "") databases.add(database);
  }
  return databases;
}

/**
 * An inline database goes with its block: into the trash as the block is removed, back as it comes back (undone).
 * Only the page's own databases, those whose parent it is: a block that shows another's leaves that one alone.
 */
async function databaseWrites(
  store: LocalStore,
  space: string,
  page: string,
  before: BlockState,
  after: BlockState,
): Promise<{ record: string; type: string; set: Record<string, unknown> }[]> {
  const was = inlineDatabases(before);
  const is = inlineDatabases(after);
  const writes: { record: string; type: string; set: Record<string, unknown> }[] = [];
  for (const database of new Set([...was, ...is])) {
    if (was.has(database) === is.has(database)) continue;
    const record = await store.get(space, database);
    if (record?.type !== "page" || record.fields.parent !== page) continue;
    const deleted = record.fields.deleted === true;
    if (!is.has(database) && !deleted)
      writes.push({ record: database, type: "page", set: { deleted: true, deletedAt: store.now() } });
    if (is.has(database) && deleted) writes.push({ record: database, type: "page", set: { deleted: false } });
  }
  return writes;
}
