import { useLocalStorage } from "@mantine/hooks";
import { useNavigate } from "@tanstack/react-router";
import { createDatabase } from "../store/databases";
import { createPage, findNode, isWithin, movePage, type Page, type PageNode } from "../store/pages";
import type { LocalStore } from "../store/store";
import { useStore } from "../store/useStore";

/** What the sidebar's trees of pages (PageTree, Favorites) share, besides their rows (TreeRow). */

/** A row of a tree, by its page and its space: a page can show in the favourites and below one of them at once. */
export interface RowRef {
  space: string;
  id: string;
  /** A favourite itself, not one of its subpages: dragged among the favourites, before or after them. */
  favorite?: boolean;
}

/** The row being dragged in any of the trees, so that a page dragged from one lands in the other. */
let dragged: RowRef | null = null;

export const draggedRow = {
  get: (): RowRef | null => dragged,
  set: (row: RowRef | null) => {
    dragged = row;
  },
};

/** Where a dragged page lands, relative to the row it's over. */
export interface Drop {
  target: RowRef;
  zone: "before" | "inside" | "after";
}

/** What a tree of pages (PageTree, Favorites) gives its rows, which are the same in both (TreeRow). */
export interface TreeContext {
  /** The row attribute that names a row's page: data-page in the space's tree, data-favorite in the favourites. */
  rowAttribute: "data-page" | "data-favorite";
  /** A space's pages, those in the trash included; undefined while they're being read. */
  pages: (space: string) => Page[] | undefined;
  /** Whether the pages of a space can be changed here: not by a reader. */
  editable: (space: string) => boolean;
  /** A space's pages among the account's favourites; null while the device doesn't know them. */
  favorites: (space: string) => Set<string> | null;
  /** The page open, if any. */
  current: { space: string; page: string } | null;
  isExpanded: (row: RowRef) => boolean;
  toggle: (row: RowRef, open?: boolean) => void;
  /** The row being dragged, if any, which dragover can't read from the drag's data. */
  dragged: () => RowRef | null;
  setDragged: (row: RowRef | null) => void;
  drop: Drop | null;
  setDrop: (drop: Drop | null) => void;
  /** Whether the row dragged may land there; onDrop then moves it. */
  canDrop: (drop: Drop) => boolean;
  onDrop: (drop: Drop) => void;
  /** Opens a new page or database, at the top of the space or inside a page. */
  onAdd: (space: string, parent: string | null, kind?: "page" | "database") => Promise<void>;
  /** A favourite's moves among the others, from its menu; undefined for any other row. */
  moveFavorite?: (row: RowRef) => { up?: () => void; down?: () => void } | undefined;
}

export function sameRow(a: RowRef | null | undefined, b: RowRef | null | undefined): boolean {
  return !!a && !!b && a.space === b.space && a.id === b.id && !!a.favorite === !!b.favorite;
}

/**
 * Whether a dragged page may move into a space's tree at a drop: in its own space, not into itself or what's below
 * it, and not into a database, whose subpages are its rows.
 */
export function canMoveInTree(pages: Page[] | undefined, dragged: RowRef, drop: Drop): boolean {
  if (!pages || dragged.space !== drop.target.space || dragged.id === drop.target.id) return false;
  if (isWithin(pages, drop.target.id, dragged.id)) return false;
  if (drop.zone === "inside") return pages.find((page) => page.id === drop.target.id)?.kind !== "database";
  return true;
}

/** Moves a dragged page in its space's tree, `tree` that space's, as a drop says (canMoveInTree). */
export function moveInTree(
  store: LocalStore,
  tree: PageNode[],
  dragged: RowRef,
  drop: Drop,
  toggle: (row: RowRef, open?: boolean) => void,
): void {
  const { space, id } = dragged;
  const target = drop.target.id;
  if (drop.zone === "inside") {
    const last = findNode(tree, target)
      ?.children.filter((child) => child.id !== id)
      .at(-1);
    toggle(drop.target, true);
    void movePage(store, space, id, target, last?.id ?? null, null);
    return;
  }
  const { parent, siblings } = siblingsOf(tree, target);
  const others = siblings.filter((sibling) => sibling.id !== id);
  const index = others.findIndex((sibling) => sibling.id === target);
  const [before, after] =
    drop.zone === "before" ? [others[index - 1], others[index]] : [others[index], others[index + 1]];
  void movePage(store, space, id, parent, before?.id ?? null, after?.id ?? null);
}

/** A tree's new page or database, opened, its parent expanded to show it. */
export function useAddPage(toggle: (row: RowRef, open?: boolean) => void) {
  const store = useStore();
  const navigate = useNavigate();
  return async (space: string, parent: string | null, kind: "page" | "database" = "page") => {
    const id = await (kind === "database" ? createDatabase : createPage)(store, space, parent);
    if (parent) toggle({ space, id: parent }, true);
    void navigate({ to: "/spaces/$space/pages/$page", params: { space, page: id } });
  };
}

/** A page's parent in the tree, and its siblings, itself included, in order. */
function siblingsOf(
  nodes: PageNode[],
  id: string,
  parent: string | null = null,
): { parent: string | null; siblings: PageNode[] } {
  if (nodes.some((node) => node.id === id)) return { parent, siblings: nodes };
  for (const node of nodes) {
    const found = siblingsOf(node.children, id, node.id);
    if (found.siblings.length) return found;
  }
  return { parent, siblings: [] };
}

/**
 * A tree's heading in the sidebar, Favourites or a space's: clicking it folds the tree away, or shows it again, as
 * remembered on the device (TreeHeading): whether it's open, and a function to flip it.
 */
export function useTreeOpen(name: "favorites" | `space.${string}`): [boolean, () => void] {
  const [collapsed, setCollapsed] = useLocalStorage({ key: `sodeli.treeCollapsed.${name}`, defaultValue: false });
  return [!collapsed, () => setCollapsed((collapsed) => !collapsed)];
}
