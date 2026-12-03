import { ActionIcon, Box, Group, Text, Tooltip } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { IconPlus, IconTable } from "@tabler/icons-react";
import { useParams } from "@tanstack/react-router";
import { useState } from "react";
import { t } from "../i18n";
import { listPages, pageTree, withoutRows } from "../store/pages";
import { favoritePages } from "../store/favorites";
import { useCanEdit } from "../store/useSpaceRole";
import { useLocalQuery, useStore } from "../store/useStore";
import { ImportButton } from "./ImportButton";
import { TrashButton } from "./TrashButton";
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

/**
 * The space's pages in the sidebar, as a tree of TreeRows, which the favourites' tree shares: open one with a click,
 * create pages and subpages, rename them, move them by dragging, and move them into the trash. A reader of the space
 * only opens them, and stars them: favourites are the account's. Which pages are expanded, and whether its heading
 * folded it away, is remembered on the device.
 */
export function PageTree({ space }: { space: string }) {
  const store = useStore();
  const pages = useLocalQuery((store) => listPages(store, space), [space]);
  const favorites = useLocalQuery((store) => favoritePages(store, space), [space]);
  const editable = useCanEdit(space);
  const params = useParams({ strict: false });
  const [expanded, setExpanded] = useLocalStorage<string[]>({
    key: `sodeli.expanded.${store.name}`,
    defaultValue: [],
  });
  const [drop, setDrop] = useState<Drop | null>(null);

  const toggle = (row: RowRef, open?: boolean) =>
    setExpanded((list) => {
      const isOpen = list.includes(row.id);
      const next = open ?? !isOpen;
      if (next === isOpen) return list;
      return next ? [...list, row.id] : list.filter((item) => item !== row.id);
    });
  const add = useAddPage(toggle);
  const [shown, toggleShown] = useTreeOpen("pages");

  if (!pages) return null;
  const tree = withoutRows(pageTree(pages));

  const context: TreeContext = {
    rowAttribute: "data-page",
    pages: (of) => (of === space ? pages : undefined),
    editable: (of) => of === space && editable,
    favorites: (of) => (of === space ? (favorites ?? null) : null),
    current: params.page ? { space, page: params.page } : null,
    isExpanded: (row) => expanded.includes(row.id),
    toggle,
    dragged: draggedRow.get,
    setDragged: draggedRow.set,
    drop,
    setDrop,
    canDrop: (drop) => {
      const from = draggedRow.get();
      return editable && from !== null && canMoveInTree(pages, from, drop);
    },
    onDrop: (drop) => {
      const from = draggedRow.get();
      if (from) moveInTree(store, tree, from, drop, toggle);
    },
    onAdd: add,
  };

  return (
    <Box>
      <Group justify="space-between" pr="xs" mb={4} wrap="nowrap">
        <TreeHeading label={t("shell.pages")} open={shown} onToggle={toggleShown} />
        <Group gap={2} wrap="nowrap" display={editable ? undefined : "none"}>
          <ImportButton space={space} />
          <Tooltip label={t("database.create")} withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              onClick={() => void add(space, null, "database")}
              aria-label={t("database.create")}
            >
              <IconTable size={14} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("pages.create")} withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              onClick={() => void add(space, null)}
              aria-label={t("pages.create")}
            >
              <IconPlus size={14} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
      {!shown ? null : tree.length === 0 ? (
        <Text size="sm" c="dimmed" px="xs">
          {t("shell.noPages")}
        </Text>
      ) : (
        <Box role="tree" aria-label={t("shell.pages")}>
          {tree.map((node) => (
            <TreeRow key={node.id} node={node} depth={0} context={context} />
          ))}
        </Box>
      )}
      <Box mt="xs" display={shown ? undefined : "none"}>
        <TrashButton space={space} pages={pages} editable={editable} />
      </Box>
    </Box>
  );
}
