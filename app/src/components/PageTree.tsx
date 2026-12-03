import { ActionIcon, Box, Group, Menu, Text, TextInput, Tooltip, UnstyledButton } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import {
  IconChevronDown,
  IconChevronRight,
  IconDots,
  IconExternalLink,
  IconPencil,
  IconPlus,
  IconStar,
  IconStarOff,
  IconTable,
  IconTrash,
} from "@tabler/icons-react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { type DragEvent, useContext, useRef, useState } from "react";
import { t } from "../i18n";
import {
  createPage,
  findNode,
  isWithin,
  listPages,
  movePage,
  type Page,
  PAGE_TITLE_MAX,
  type PageNode,
  pageTree,
  renamePage,
  trashPage,
  withoutRows,
} from "../store/pages";
import { createDatabase } from "../store/databases";
import { favoritePages, setFavorite } from "../store/favorites";
import { useCanEdit } from "../store/useSpaceRole";
import { useLocalQuery, useStore } from "../store/useStore";
import { ContextMenu } from "./ContextMenu";
import { PageIcon } from "./PageIcon";
import { OpenInTab } from "./useTabs";
import { pageTitle } from "./pageTitle";
import { ImportButton } from "./ImportButton";
import { TrashButton } from "./TrashButton";

/** Where a dragged page lands, relative to the row it's over. */
type Drop = { target: string; zone: "before" | "inside" | "after" };

interface TreeContext {
  space: string;
  /** Whether the pages can be changed here: not by a reader. */
  editable: boolean;
  pages: Page[];
  current: string | undefined;
  /** The space's pages among the account's favourites; null while the device doesn't know them. */
  favorites: Set<string> | null;
  expanded: string[];
  toggle: (id: string, open?: boolean) => void;
  /** The page being dragged, if any, which dragover can't read from the drag's data. */
  dragged: () => string | null;
  setDragged: (id: string | null) => void;
  drop: Drop | null;
  setDrop: (drop: Drop | null) => void;
  onDrop: (drop: Drop) => void;
}

/**
 * The space's pages in the sidebar, as a tree: open one with a click, create pages and subpages, rename them, move
 * them by dragging (onto the upper or lower edge of a row to go before or after it, onto its middle to go inside),
 * and move them into the trash. A reader of the space only opens them, and stars them: favourites are the account's. Which pages are expanded is remembered on the
 * device.
 */
export function PageTree({ space }: { space: string }) {
  const store = useStore();
  const navigate = useNavigate();
  const pages = useLocalQuery((store) => listPages(store, space), [space]);
  const favorites = useLocalQuery((store) => favoritePages(store, space), [space]);
  const editable = useCanEdit(space);
  const params = useParams({ strict: false });
  const [expanded, setExpanded] = useLocalStorage<string[]>({
    key: `sodeli.expanded.${store.name}`,
    defaultValue: [],
  });
  const dragged = useRef<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);

  if (!pages) return null;
  const tree = withoutRows(pageTree(pages));

  const toggle = (id: string, open?: boolean) =>
    setExpanded((list) => {
      const isOpen = list.includes(id);
      const next = open ?? !isOpen;
      if (next === isOpen) return list;
      return next ? [...list, id] : list.filter((item) => item !== id);
    });

  const add = async (parent: string | null, kind: "page" | "database" = "page") => {
    const id = await (kind === "database" ? createDatabase : createPage)(store, space, parent);
    if (parent) toggle(parent, true);
    void navigate({ to: "/spaces/$space/pages/$page", params: { space, page: id } });
  };

  const onDrop = ({ target, zone }: Drop) => {
    const id = dragged.current;
    dragged.current = null;
    setDrop(null);
    if (!id || id === target || isWithin(pages, target, id)) return;
    if (zone === "inside") {
      const last = findNode(tree, target)
        ?.children.filter((child) => child.id !== id)
        .at(-1);
      toggle(target, true);
      void movePage(store, space, id, target, last?.id ?? null, null);
      return;
    }
    const { parent, siblings } = siblingsOf(tree, target);
    const others = siblings.filter((sibling) => sibling.id !== id);
    const index = others.findIndex((sibling) => sibling.id === target);
    const [before, after] = zone === "before" ? [others[index - 1], others[index]] : [others[index], others[index + 1]];
    void movePage(store, space, id, parent, before?.id ?? null, after?.id ?? null);
  };

  const context: TreeContext = {
    space,
    editable,
    pages,
    current: params.page,
    favorites: favorites ?? null,
    expanded,
    toggle,
    dragged: () => dragged.current,
    setDragged: (id) => {
      dragged.current = id;
    },
    drop,
    setDrop,
    onDrop,
  };

  return (
    <Box>
      <Group justify="space-between" px="xs" mb={4} wrap="nowrap">
        <Text size="xs" fw={600} c="dimmed">
          {t("shell.pages")}
        </Text>
        <Group gap={2} wrap="nowrap" display={editable ? undefined : "none"}>
          <ImportButton space={space} />
          <Tooltip label={t("database.create")} withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              onClick={() => void add(null, "database")}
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
              onClick={() => void add(null)}
              aria-label={t("pages.create")}
            >
              <IconPlus size={14} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
      {tree.length === 0 ? (
        <Text size="sm" c="dimmed" px="xs">
          {t("shell.noPages")}
        </Text>
      ) : (
        <Box role="tree" aria-label={t("shell.pages")}>
          {tree.map((node) => (
            <TreeRow key={node.id} node={node} depth={0} context={context} onAdd={add} />
          ))}
        </Box>
      )}
      <Box mt="xs">
        <TrashButton space={space} pages={pages} editable={editable} />
      </Box>
    </Box>
  );
}

function TreeRow({
  node,
  depth,
  context,
  onAdd,
}: {
  node: PageNode;
  depth: number;
  context: TreeContext;
  onAdd: (parent: string | null, kind?: "page" | "database") => Promise<void>;
}) {
  const store = useStore();
  const navigate = useNavigate();
  const openInTab = useContext(OpenInTab);
  const [renaming, setRenaming] = useState(false);
  const [hovered, setHovered] = useState(false);
  const open = context.expanded.includes(node.id);
  const active = context.current === node.id;
  const drop = context.drop?.target === node.id ? context.drop.zone : null;

  const zoneOf = (event: DragEvent<HTMLElement>): Drop["zone"] => {
    const rect = event.currentTarget.getBoundingClientRect();
    const y = (event.clientY - rect.top) / rect.height;
    return y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
  };

  const canDrop = () => {
    const id = context.dragged();
    return id !== null && id !== node.id && !isWithin(context.pages, node.id, id);
  };
  // A database's subpages are its rows: nothing goes inside it from the tree.
  const zoneAt = (event: DragEvent<HTMLElement>): Drop["zone"] => {
    const zone = zoneOf(event);
    if (zone !== "inside" || node.kind !== "database") return zone;
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY - rect.top < rect.height / 2 ? "before" : "after";
  };

  const trash = async () => {
    await trashPage(store, context.space, node.id);
    if (context.current && isWithin(context.pages, context.current, node.id)) void navigate({ to: "/" });
  };

  const favorite = context.favorites?.has(node.id) ?? false;
  const items = (
    <>
      {openInTab && (
        <Menu.Item
          leftSection={<IconExternalLink size={16} />}
          onClick={() => openInTab(`/spaces/${encodeURIComponent(context.space)}/pages/${encodeURIComponent(node.id)}`)}
        >
          {t("tabs.openInTab")}
        </Menu.Item>
      )}
      {context.favorites && (
        <Menu.Item
          leftSection={favorite ? <IconStarOff size={16} /> : <IconStar size={16} />}
          onClick={() => void setFavorite(store, context.space, node.id, !favorite)}
        >
          {favorite ? t("favorites.remove") : t("favorites.add")}
        </Menu.Item>
      )}
      {context.editable && node.kind === "page" && (
        <>
          <Menu.Item leftSection={<IconPlus size={16} />} onClick={() => void onAdd(node.id)}>
            {t("pages.createSubpage")}
          </Menu.Item>
          <Menu.Item leftSection={<IconTable size={16} />} onClick={() => void onAdd(node.id, "database")}>
            {t("database.createInside")}
          </Menu.Item>
        </>
      )}
      {context.editable && (
        <>
          <Menu.Item leftSection={<IconPencil size={16} />} onClick={() => setRenaming(true)}>
            {t("pages.rename")}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => void trash()}>
            {t("pages.trash")}
          </Menu.Item>
        </>
      )}
    </>
  );

  return (
    <div role="treeitem" aria-expanded={node.children.length ? open : undefined} aria-selected={active}>
      <ContextMenu items={items} disabled={renaming}>
        <Group
          gap={2}
          wrap="nowrap"
          pl={depth * 14}
          draggable={context.editable && !renaming}
          data-page={node.id}
          data-depth={depth}
          data-drop={drop ?? undefined}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onDragStart={(event) => {
            context.setDragged(node.id);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", pageTitle(node));
          }}
          onDragEnd={() => {
            context.setDragged(null);
            context.setDrop(null);
          }}
          onDragOver={(event) => {
            if (!canDrop()) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const zone = zoneAt(event);
            if (context.drop?.target !== node.id || context.drop.zone !== zone)
              context.setDrop({ target: node.id, zone });
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null) && context.drop?.target === node.id)
              context.setDrop(null);
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (canDrop()) context.onDrop({ target: node.id, zone: zoneAt(event) });
          }}
          style={{
            borderRadius: "var(--mantine-radius-sm)",
            background: active
              ? "var(--mantine-primary-color-light)"
              : hovered
                ? "var(--mantine-color-default-hover)"
                : undefined,
            boxShadow:
              drop === "inside"
                ? "inset 0 0 0 2px var(--mantine-primary-color-filled)"
                : drop === "before"
                  ? "inset 0 2px 0 var(--mantine-primary-color-filled)"
                  : drop === "after"
                    ? "inset 0 -2px 0 var(--mantine-primary-color-filled)"
                    : undefined,
          }}
        >
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() => context.toggle(node.id)}
            aria-label={open ? t("pages.collapse") : t("pages.expand")}
            style={{ visibility: node.children.length ? "visible" : "hidden" }}
          >
            {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          </ActionIcon>
          {renaming ? (
            <RenameInput
              title={node.title}
              onDone={(title) => {
                setRenaming(false);
                if (title !== null && title !== node.title) void renamePage(store, context.space, node.id, title);
              }}
            />
          ) : (
            <UnstyledButton
              renderRoot={(props) => (
                <Link to="/spaces/$space/pages/$page" params={{ space: context.space, page: node.id }} {...props} />
              )}
              draggable={false}
              py={6}
              style={{ flex: 1, minWidth: 0 }}
            >
              <Group gap={6} wrap="nowrap">
                <PageIcon icon={node.icon} database={node.kind === "database"} />
                <Text
                  size="sm"
                  truncate
                  fw={active ? 500 : undefined}
                  c={
                    node.title.trim() === ""
                      ? "dimmed"
                      : active
                        ? "var(--mantine-primary-color-light-color)"
                        : undefined
                  }
                >
                  {pageTitle(node)}
                </Text>
              </Group>
            </UnstyledButton>
          )}
          {context.editable && (
            <Menu position="bottom-start" withinPortal>
              <Menu.Target>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size="sm"
                  aria-label={t("pages.actions", { title: pageTitle(node) })}
                  style={{ opacity: hovered || active ? 1 : 0 }}
                >
                  <IconDots size={14} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>{items}</Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </ContextMenu>
      {open && node.children.length > 0 && (
        <div role="group">
          {node.children.map((child) => (
            <TreeRow key={child.id} node={child} depth={depth + 1} context={context} onAdd={onAdd} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The title being renamed in place: Enter or leaving it keeps it, Escape doesn't. */
function RenameInput({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  const [value, setValue] = useState(title);
  const done = useRef(false);
  const finish = (result: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(result);
  };

  return (
    <TextInput
      size="xs"
      autoFocus
      value={value}
      maxLength={PAGE_TITLE_MAX}
      aria-label={t("pages.title")}
      placeholder={t("pages.untitled")}
      onChange={(event) => setValue(event.currentTarget.value)}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={() => finish(value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish(value);
        if (event.key === "Escape") finish(null);
      }}
      style={{ flex: 1 }}
    />
  );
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
