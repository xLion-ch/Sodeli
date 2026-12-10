import { ActionIcon, Group, Menu, Text, TextInput, UnstyledButton } from "@mantine/core";
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconChevronRight,
  IconDots,
  IconExternalLink,
  IconFolderSymlink,
  IconPencil,
  IconPlus,
  IconStar,
  IconStarOff,
  IconTable,
  IconTrash,
} from "@tabler/icons-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { type DragEvent, type ReactNode, useContext, useRef, useState } from "react";
import { t } from "../i18n";
import { setFavorite } from "../store/favorites";
import { isWithin, movePageToEnd, PAGE_TITLE_MAX, type PageNode, renamePage, trashPage } from "../store/pages";
import { useStore } from "../store/useStore";
import { ContextMenu } from "./ContextMenu";
import { PageIcon } from "./PageIcon";
import { PagePicker } from "./PagePicker";
import { pageTitle } from "./pageTitle";
import { type Drop, type RowRef, sameRow, type TreeContext } from "./pageTrees";
import { OpenInTab } from "./useTabs";

/** A tree's heading in the sidebar, Favourites or a space's, which folds the tree away (useTreeOpen). */
export function TreeHeading({
  label,
  icon,
  open,
  onToggle,
}: {
  label: string;
  /** Before its label: a space's icon. */
  icon?: ReactNode;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <UnstyledButton
      onClick={onToggle}
      aria-expanded={open}
      data-tree-heading
      px="xs"
      style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, borderRadius: "var(--mantine-radius-sm)" }}
    >
      {icon}
      <Text size={icon ? "sm" : "xs"} fw={icon ? 500 : 600} c={icon ? undefined : "dimmed"} truncate>
        {label}
      </Text>
      {open ? (
        <IconChevronDown size={12} color="var(--mantine-color-dimmed)" />
      ) : (
        <IconChevronRight size={12} color="var(--mantine-color-dimmed)" />
      )}
    </UnstyledButton>
  );
}

/**
 * A page in a tree of the sidebar, with its subpages below it while it's expanded: open it with a click, and, where
 * its space may be changed, create subpages in it, rename it, move it by dragging (onto the upper or lower edge of a
 * row to go before or after it, onto its middle to go inside) or with Move to… and a page picker, where dragging
 * doesn't work, and move it into the trash. Anyone stars it.
 */
export function TreeRow({
  node,
  depth,
  context,
  favorite,
}: {
  node: PageNode;
  depth: number;
  context: TreeContext;
  /** A favourite itself, at the top of the favourites. */
  favorite?: boolean;
}) {
  const store = useStore();
  const navigate = useNavigate();
  const openInTab = useContext(OpenInTab);
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [hovered, setHovered] = useState(false);
  const row: RowRef = { space: node.space, id: node.id, favorite };
  const editable = context.editable(node.space);
  const open = context.isExpanded(row);
  const active = context.current?.space === node.space && context.current.page === node.id;
  const drop = sameRow(context.drop?.target, row) ? context.drop!.zone : null;

  // A database's subpages are its rows: nothing goes inside it from the tree.
  const zoneAt = (event: DragEvent<HTMLElement>): Drop["zone"] => {
    const rect = event.currentTarget.getBoundingClientRect();
    const y = (event.clientY - rect.top) / rect.height;
    const zone = y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
    if (zone !== "inside" || node.kind !== "database") return zone;
    return y < 0.5 ? "before" : "after";
  };
  const dropAt = (event: DragEvent<HTMLElement>): Drop | null => {
    const dragged = context.dragged();
    if (dragged === null || sameRow(dragged, row)) return null;
    const drop: Drop = { target: row, zone: zoneAt(event) };
    return context.canDrop(drop) ? drop : null;
  };

  const trash = async () => {
    await trashPage(store, node.space, node.id);
    const current = context.current;
    const pages = context.pages(node.space);
    if (current?.space === node.space && pages && isWithin(pages, current.page, node.id)) void navigate({ to: "/" });
  };

  const starred = context.favorites(node.space)?.has(node.id) ?? false;
  const moves = favorite ? context.moveFavorite?.(row) : undefined;
  const items = (
    <>
      {openInTab && (
        <Menu.Item
          leftSection={<IconExternalLink size={16} />}
          onClick={() => openInTab(`/spaces/${encodeURIComponent(node.space)}/pages/${encodeURIComponent(node.id)}`)}
        >
          {t("tabs.openInTab")}
        </Menu.Item>
      )}
      {moves && (
        <>
          <Menu.Item leftSection={<IconArrowUp size={16} />} disabled={!moves.up} onClick={moves.up}>
            {t("favorites.moveUp")}
          </Menu.Item>
          <Menu.Item leftSection={<IconArrowDown size={16} />} disabled={!moves.down} onClick={moves.down}>
            {t("favorites.moveDown")}
          </Menu.Item>
        </>
      )}
      {context.favorites(node.space) && (
        <Menu.Item
          leftSection={starred ? <IconStarOff size={16} /> : <IconStar size={16} />}
          onClick={() => void setFavorite(store, node.space, node.id, !starred)}
        >
          {starred ? t("favorites.remove") : t("favorites.add")}
        </Menu.Item>
      )}
      {editable && node.kind === "page" && (
        <>
          <Menu.Item leftSection={<IconPlus size={16} />} onClick={() => void context.onAdd(node.space, node.id)}>
            {t("pages.createSubpage")}
          </Menu.Item>
          <Menu.Item
            leftSection={<IconTable size={16} />}
            onClick={() => void context.onAdd(node.space, node.id, "database")}
          >
            {t("database.createInside")}
          </Menu.Item>
        </>
      )}
      {editable && (
        <>
          <Menu.Item leftSection={<IconPencil size={16} />} onClick={() => setRenaming(true)}>
            {t("pages.rename")}
          </Menu.Item>
          <Menu.Item leftSection={<IconFolderSymlink size={16} />} onClick={() => setMoving(true)}>
            {t("pages.moveTo")}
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
          // Favourites move among themselves whoever may change their pages.
          draggable={(editable || !!favorite) && !renaming}
          {...{ [context.rowAttribute]: node.id }}
          data-depth={depth}
          data-drop={drop ?? undefined}
          // A mouse's alone: iOS takes a tap that shows something on hover (the dots) for a hover, and clicks only on
          // a second tap.
          onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onDragStart={(event) => {
            event.stopPropagation();
            context.setDragged(row);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", pageTitle(node));
          }}
          onDragEnd={() => {
            context.setDragged(null);
            context.setDrop(null);
          }}
          onDragOver={(event) => {
            const next = dropAt(event);
            if (!next) {
              if (sameRow(context.drop?.target, row)) context.setDrop(null);
              return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (!sameRow(context.drop?.target, row) || context.drop?.zone !== next.zone) context.setDrop(next);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null) && sameRow(context.drop?.target, row))
              context.setDrop(null);
          }}
          onDrop={(event) => {
            event.preventDefault();
            const next = dropAt(event);
            context.setDrop(null);
            if (next) context.onDrop(next);
            context.setDragged(null);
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
            onClick={() => context.toggle(row)}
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
                if (title !== null && title !== node.title) void renamePage(store, node.space, node.id, title);
              }}
            />
          ) : (
            <UnstyledButton
              renderRoot={(props) => (
                <Link to="/spaces/$space/pages/$page" params={{ space: node.space, page: node.id }} {...props} />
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
          {(editable || moves) && (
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
      {editable && (
        <PagePicker
          opened={moving}
          title={t("pages.moveToTitle", { title: pageTitle(node) })}
          spaces={[node.space]}
          // Not into itself, nor below it.
          exclude={(space, id) => isWithin(context.pages(space) ?? [], id, node.id)}
          onPick={({ parent }) => {
            if (parent) context.toggle({ space: node.space, id: parent }, true);
            void movePageToEnd(store, node.space, node.id, parent);
          }}
          onClose={() => setMoving(false)}
        />
      )}
      {open && node.children.length > 0 && (
        <div role="group">
          {node.children.map((child) => (
            <TreeRow key={child.id} node={child} depth={depth + 1} context={context} />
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
