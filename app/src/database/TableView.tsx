import { ActionIcon, Button, Group, Menu, Table, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { IconDots, IconExternalLink, IconFileText, IconPlus, IconTrash } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { usePageRoute } from "../store/viewing";
import { type KeyboardEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { ContextMenu } from "../components/ContextMenu";
import { OpenInTab } from "../components/useTabs";
import { matches } from "../shortcuts/keys";
import { apple } from "../shortcuts/useShortcut";
import "./table.css";
import { pageTitle } from "../components/pageTitle";
import { PopoverSheet } from "../components/PopoverSheet";
import { t } from "../i18n";
import { addProperty, addRow, type DatabaseData, moveColumn, type OptionColor, type Row } from "../store/databases";
import { trashPage } from "../store/pages";
import { useStore } from "../store/useStore";
import { COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN } from "../store/views";
import { Cell } from "./Cell";
import { rowBackground } from "./query";
import { type Column, columnName, columnsOf, columnType, movableKeys } from "./columns";
import { PropertyEditor } from "./PropertyEditor";
import { TYPE_ICONS } from "./types";
import { useColumnDrag } from "./useColumnDrag";

/** A column's width until it's resized. */
function defaultWidth(column: Column): number {
  return column.kind === "title" ? 260 : 180;
}

/**
 * Rows as a table: a column per property, each cell edited in place, and by the keyboard. A column's header opens its
 * settings, moves it by dragging it (the rows' titles too), and resizes it by its right edge, which a double click
 * puts back; the last one adds a property; under the rows, a new one.
 */
export function TableView({
  data,
  columns,
  rows,
  editable,
  newRow,
  focusRow = null,
  colors,
  widths = {},
  onResize,
}: {
  data: DatabaseData;
  columns: Column[];
  rows: Row[];
  editable: boolean;
  /** The rows' colours, by id, for those the view colours. */
  colors?: Map<string, OptionColor>;
  /** The view's widths of the columns resized, by key. */
  widths?: Record<string, number>;
  /** A column's new width, or null for its default one. */
  onResize?: (key: string, width: number | null) => void;
  /** A row added elsewhere (the view's New at the top), whose title takes the focus as a row added here does. */
  focusRow?: string | null;
  /** A new row, between two (or last), with the cells it needs to show in the view, as its filters say. */
  newRow?: (between?: { before: string | null; after: string | null }) => Promise<string>;
}) {
  const store = useStore();
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const space = data.database.space;
  const [editing, setEditing] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const table = useRef<HTMLTableElement>(null);
  // The column being resized, at the width it has so far: stored as the pointer lets go.
  const [resizing, setResizing] = useState<{ key: string; width: number } | null>(null);
  const widthOf = (column: Column) =>
    resizing?.key === column.key ? resizing.width : (widths[column.key] ?? defaultWidth(column));
  const total = 32 + columns.reduce((sum, column) => sum + widthOf(column), 0) + 44;
  const drag = useColumnDrag(
    movableKeys(columnsOf(data)),
    (key, before, after) => void moveColumn(store, space, data.database.id, key, before, after),
    "x",
  );

  const cellAt = (row: number, column: number) =>
    table.current?.querySelector<HTMLElement>(`td[data-cell="${row}:${column}"]`) ?? null;

  /**
   * The keyboard in the table (src/shortcuts): arrows move between cells, Enter edits one, Escape or Enter stops, ↑
   * and ↓ go on to the cell above or below while editing text, Space opens the row's page, and Mod+Enter adds a row
   * below. In the capture phase, so that it comes before the editor of the page an inline database is in.
   */
  const onKeyDownCapture = (event: KeyboardEvent<HTMLTableElement>) => {
    const target = event.target as HTMLElement;
    // Not a cell's dropdown, which is elsewhere in the document.
    if (!event.currentTarget.contains(target) || event.nativeEvent.isComposing) return;
    const cell = target.closest<HTMLElement>("td[data-cell]");
    if (!cell) return;
    const [row, column] = cell.dataset.cell!.split(":").map(Number) as [number, number];
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const move = (toRow: number, toColumn: number) => {
      const next = cellAt(toRow, toColumn);
      if (next) next.focus();
      return next !== null;
    };

    if (matches("Mod+Enter", event, apple)) {
      if (!editable) return;
      handled();
      const between = { before: rows[row]!.id, after: rows[row + 1]?.id ?? null };
      void (newRow ? newRow(between) : addRow(store, space, data.database.id, {}, between)).then(setAdded);
      return;
    }
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    if (!plain) return;

    if (target === cell) {
      const arrows: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      const arrow = arrows[event.key];
      if (arrow) {
        handled();
        move(row + arrow[0], column + arrow[1]);
      } else if (event.key === "Enter") {
        handled();
        const control = cell.querySelector<HTMLElement>("input:not([type=checkbox]), textarea, button, input");
        if (control instanceof HTMLInputElement && control.type !== "checkbox") {
          control.focus();
          control.setSelectionRange(control.value.length, control.value.length);
        } else {
          control?.click();
        }
      } else if (event.key === " ") {
        handled();
        void navigate(pageRoute(rows[row]!.space, rows[row]!.id));
      }
      return;
    }
    // Editing a text: Enter and Escape stop, ↑ and ↓ go on, leaving the text as typed (Cell saves every keystroke).
    if (!(target instanceof HTMLInputElement) || target.type === "checkbox") return;
    if (event.key === "Enter" || event.key === "Escape") {
      handled();
      cell.focus();
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      if (move(row + (event.key === "ArrowUp" ? -1 : 1), column)) handled();
    }
  };

  const add = async () => {
    const id = await addProperty(store, space, data.database.id, "", "text");
    setEditing(id);
  };

  return (
    <div>
      <Table.ScrollContainer minWidth={total}>
        <Table
          ref={table}
          miw={total}
          withColumnBorders
          verticalSpacing={2}
          layout="fixed"
          data-database-table
          onKeyDownCapture={onKeyDownCapture}
        >
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={32} p={0} />
              {columns.map((column) => (
                <Table.Th
                  key={column.key}
                  w={widthOf(column)}
                  p={0}
                  {...(editable && column.kind !== "reverse" && resizing === null ? drag.dragProps(column.key) : {})}
                  style={{ boxShadow: drag.dropLine(column.key), position: "relative" }}
                >
                  <Header
                    data={data}
                    column={column}
                    editable={editable}
                    opened={editing === column.key}
                    onOpen={(open) => setEditing(open ? column.key : null)}
                  />
                  {editable && onResize && (
                    <ResizeHandle
                      name={columnName(column, t("database.titleColumn")) || t("database.unnamed")}
                      width={widthOf(column)}
                      onResize={(width) => setResizing(width === null ? null : { key: column.key, width })}
                      onDone={(width) => {
                        setResizing(null);
                        onResize(column.key, width);
                      }}
                    />
                  )}
                </Table.Th>
              ))}
              <Table.Th miw={44} p={0}>
                {editable && (
                  <Tooltip label={t("database.addProperty")} withArrow>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size="sm"
                      m={4}
                      aria-label={t("database.addProperty")}
                      onClick={() => void add()}
                    >
                      <IconPlus size={14} />
                    </ActionIcon>
                  </Tooltip>
                )}
              </Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row, rowIndex) => (
              <ContextMenu key={row.id} items={<RowMenuItems row={row} editable={editable} />}>
                <Table.Tr
                  data-row={row.title}
                  data-row-color={colors?.get(row.id)}
                  style={rowBackground(colors?.get(row.id))}
                >
                  <Table.Td p={0}>
                    <RowMenu row={row} editable={editable} />
                  </Table.Td>
                  {columns.map((column, columnIndex) => (
                    <Table.Td
                      key={column.key}
                      px={6}
                      tabIndex={-1}
                      data-cell={`${rowIndex}:${columnIndex}`}
                      style={{ verticalAlign: "top" }}
                    >
                      <Cell
                        data={data}
                        row={row}
                        column={column}
                        editable={editable}
                        autoFocus={(row.id === added || row.id === focusRow) && column.kind === "title"}
                      />
                    </Table.Td>
                  ))}
                  <Table.Td />
                </Table.Tr>
              </ContextMenu>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {editable && (
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          leftSection={<IconPlus size={14} />}
          onClick={() => void (newRow ? newRow() : addRow(store, space, data.database.id)).then(setAdded)}
        >
          {t("database.newRow")}
        </Button>
      )}
    </div>
  );
}

/**
 * The right edge of a column's header, which resizes it as the pointer drags it, and puts its default width back on a
 * double click. Not a column's drag, which it takes the pointer from.
 */
function ResizeHandle({
  name,
  width,
  onResize,
  onDone,
}: {
  name: string;
  width: number;
  /** The width so far, or null when the drag is given up. */
  onResize: (width: number | null) => void;
  /** The width to keep, or null for the default one. */
  onDone: (width: number | null) => void;
}) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const clamp = (value: number) => Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, Math.round(value)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("database.resizeColumn", { name })}
      aria-valuenow={width}
      data-resize-column={name}
      className="sodeli-resize-handle"
      draggable={false}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, width };
        onResize(width);
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        onResize(clamp(start.current.width + event.clientX - start.current.x));
      }}
      onPointerUp={(event) => {
        if (!start.current) return;
        const next = clamp(start.current.width + event.clientX - start.current.x);
        const moved = next !== start.current.width;
        start.current = null;
        if (moved) onDone(next);
        else onResize(null);
      }}
      onPointerCancel={() => {
        start.current = null;
        onResize(null);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onDone(null);
      }}
      onClick={(event) => event.stopPropagation()}
      onDragStart={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
}

/** A column's name and type's icon, which opens its settings. */
export function Header({
  data,
  column,
  editable,
  opened,
  onOpen,
}: {
  data: DatabaseData;
  column: Column;
  editable: boolean;
  opened: boolean;
  onOpen: (open: boolean) => void;
}) {
  const Icon = TYPE_ICONS[column.kind === "title" ? "title" : columnType(column)];
  const name = columnName(column, t("database.titleColumn"));
  const target = useRef<HTMLButtonElement>(null);
  // A new column may be past the table's visible width: its settings show only once it's in view.
  useEffect(() => {
    if (opened) target.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [opened]);
  const label = (
    <Group gap={6} wrap="nowrap" px={8} py={6}>
      <Icon size={14} style={{ flex: "none", opacity: 0.6 }} />
      <Text size="sm" fw={500} truncate c={name === "" ? "dimmed" : undefined}>
        {name || t("database.unnamed")}
      </Text>
    </Group>
  );
  if (!editable || column.kind === "title") return label;
  return (
    <PopoverSheet
      opened={opened}
      onChange={onOpen}
      position="bottom-start"
      shadow="md"
      trapFocus
      title={name || t("database.unnamed")}
      target={
        <UnstyledButton
          ref={target}
          onClick={() => onOpen(!opened)}
          style={{ width: "100%" }}
          aria-label={t("database.propertySettings", { name: name || t("database.unnamed") })}
        >
          {label}
        </UnstyledButton>
      }
    >
      <PropertyEditor data={data} column={column} />
    </PopoverSheet>
  );
}

/** A row's actions: open it as a page, move it into the trash. */
export function RowMenu({ row, editable }: { row: Row; editable: boolean }) {
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          m={4}
          aria-label={t("pages.actions", { title: pageTitle(row) })}
        >
          <IconDots size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <RowMenuItems row={row} editable={editable} />
      </Menu.Dropdown>
    </Menu>
  );
}

/** A row's actions, in its menu and its right-click menu: open it, in a tab of its own too, move it into the trash. */
export function RowMenuItems({ row, editable, children }: { row: Row; editable: boolean; children?: ReactNode }) {
  const store = useStore();
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const openInTab = useContext(OpenInTab);
  const route = pageRoute(row.space, row.id);
  return (
    <>
      <Menu.Item leftSection={<IconFileText size={16} />} onClick={() => void navigate(route)}>
        {t("database.openRow")}
      </Menu.Item>
      {openInTab && route.to === "/spaces/$space/pages/$page" && (
        <Menu.Item
          leftSection={<IconExternalLink size={16} />}
          onClick={() => openInTab(`/spaces/${encodeURIComponent(row.space)}/pages/${encodeURIComponent(row.id)}`)}
        >
          {t("tabs.openInTab")}
        </Menu.Item>
      )}
      {children}
      {editable && (
        <Menu.Item
          color="red"
          leftSection={<IconTrash size={16} />}
          onClick={() => void trashPage(store, row.space, row.id)}
        >
          {t("pages.trash")}
        </Menu.Item>
      )}
    </>
  );
}
