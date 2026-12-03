import { Box } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { t } from "../i18n";
import { favoriteKey, listFavorites, moveFavorite } from "../store/favorites";
import { listPages, type Page, type PageNode, pageTree, withoutRows } from "../store/pages";
import { canEdit } from "../store/useSpaceRole";
import { useLocalQuery, useStore } from "../store/useStore";
import {
  canMoveInTree,
  draggedRow,
  type Drop,
  moveInTree,
  type RowRef,
  type TreeContext,
  useAddPage,
  useTreeOpen,
} from "./pageTrees";
import { TreeHeading, TreeRow } from "./TreeRow";

/** The favourites, and for each space they're in, its pages and whether the account may change them. */
interface FavoritesData {
  favorites: PageNode[];
  pages: Map<string, Page[]>;
  editable: Set<string>;
}

async function readFavorites(store: Parameters<typeof listFavorites>[0]): Promise<FavoritesData> {
  const favorites = await listFavorites(store);
  const spaces = new Set(favorites.map((page) => page.space));
  const roles = await store.spaces();
  const pages = new Map(
    await Promise.all([...spaces].map(async (space) => [space, await listPages(store, space)] as const)),
  );
  const editable = new Set(roles.filter((space) => spaces.has(space.id) && canEdit(space.role)).map((s) => s.id));
  return { favorites, pages, editable };
}

const PAGE_PATH = /^\/spaces\/([^/]+)\/pages\/([^/]+)$/;

/**
 * The sidebar's favourites, of every space, above the space's pages, each with its subpages as a tree, which works as
 * the page tree does (the same TreeRow): its pages open, move, are renamed and go into the trash the same way. Which
 * are expanded is remembered on the device, apart from the page tree. Favourites are ordered by dragging them onto the
 * upper or lower edge of another, or from their menus; dropped onto the middle of a page, a page goes inside it, and a
 * subpage dropped beside another moves beside it. Its heading folds it away. Nothing while there are none.
 */
export function Favorites() {
  const store = useStore();
  const data = useLocalQuery(readFavorites, []);
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const [expanded, setExpanded] = useLocalStorage<string[]>({
    key: `sodeli.favoritesExpanded.${store.name}`,
    defaultValue: [],
  });
  const [drop, setDrop] = useState<Drop | null>(null);
  const keyOf = (row: RowRef) => `${row.space}/${row.id}`;
  const toggle = (row: RowRef, open?: boolean) =>
    setExpanded((list) => {
      const key = keyOf(row);
      const isOpen = list.includes(key);
      const next = open ?? !isOpen;
      if (next === isOpen) return list;
      return next ? [...list, key] : list.filter((item) => item !== key);
    });
  const add = useAddPage(toggle);
  const [shown, toggleShown] = useTreeOpen("favorites");

  const pages = data?.favorites ?? [];
  if (!data || pages.length === 0) return null;
  const order = pages.map((page) => favoriteKey(page.space, page.id));
  const reorder = (row: RowRef, index: number) => {
    const key = favoriteKey(row.space, row.id);
    const others = order.filter((other) => other !== key);
    void moveFavorite(store, key, others[index - 1] ?? null, others[index] ?? null);
  };
  const isReorder = (drop: Drop) => !!draggedRow.get()?.favorite && !!drop.target.favorite && drop.zone !== "inside";
  const match = PAGE_PATH.exec(pathname);

  const context: TreeContext = {
    rowAttribute: "data-favorite",
    pages: (space) => data.pages.get(space),
    editable: (space) => data.editable.has(space),
    favorites: (space) => new Set(pages.filter((page) => page.space === space).map((page) => page.id)),
    current: match ? { space: decodeURIComponent(match[1]!), page: decodeURIComponent(match[2]!) } : null,
    isExpanded: (row) => expanded.includes(keyOf(row)),
    toggle,
    dragged: draggedRow.get,
    setDragged: draggedRow.set,
    drop,
    setDrop,
    canDrop: (drop) => {
      const from = draggedRow.get();
      if (!from) return false;
      if (isReorder(drop)) return true;
      // Beside a favourite is among the favourites, which only favourites move to.
      if (drop.target.favorite && drop.zone !== "inside") return false;
      return data.editable.has(from.space) && canMoveInTree(data.pages.get(from.space), from, drop);
    },
    onDrop: (drop) => {
      const from = draggedRow.get();
      if (!from) return;
      if (isReorder(drop)) {
        const others = order.filter((key) => key !== favoriteKey(from.space, from.id));
        const at = others.indexOf(favoriteKey(drop.target.space, drop.target.id));
        reorder(from, at + (drop.zone === "after" ? 1 : 0));
        return;
      }
      const spacePages = data.pages.get(from.space);
      if (spacePages) moveInTree(store, withoutRows(pageTree(spacePages)), from, drop, toggle);
    },
    onAdd: add,
    moveFavorite: (row) => {
      const index = order.indexOf(favoriteKey(row.space, row.id));
      if (index < 0) return undefined;
      return {
        up: index > 0 ? () => reorder(row, index - 1) : undefined,
        down: index < order.length - 1 ? () => reorder(row, index + 1) : undefined,
      };
    },
  };

  return (
    <Box mb="md" data-favorites>
      <Box mb={4}>
        <TreeHeading label={t("shell.favorites")} open={shown} onToggle={toggleShown} />
      </Box>
      {shown && (
        <Box role="tree" aria-label={t("shell.favorites")}>
          {pages.map((page) => (
            <TreeRow key={`${page.space}/${page.id}`} node={page} depth={0} context={context} favorite />
          ))}
        </Box>
      )}
    </Box>
  );
}
