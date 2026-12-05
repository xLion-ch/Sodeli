import { ActionIcon, Button, Group, Menu, SegmentedControl, Stack, TextInput, Tooltip } from "@mantine/core";
import { useFocusWithin, useLocalStorage, useMergedRef } from "@mantine/hooks";
import {
  IconArrowLeft,
  IconArrowRight,
  IconCalendarMonth,
  IconCalendarShare,
  IconDots,
  IconLayoutGrid,
  IconLayoutKanban,
  IconList,
  IconPencil,
  IconPlus,
  IconSearch,
  IconTable,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useShortcut } from "../shortcuts/useShortcut";
import { phone } from "../installed";
import { language, t } from "../i18n";
import type { TextId } from "../i18n/texts";
import { addRow, type CellValue, loadDatabase } from "../store/databases";
import { renamePage } from "../store/pages";
import { useSpaceRole } from "../store/useSpaceRole";
import { useLocalQuery, useStore } from "../store/useStore";
import { usePageRoute } from "../store/viewing";
import {
  createView,
  type Layout,
  LAYOUTS,
  listViews,
  moveView,
  updateView,
  type View,
  VIEW_NAME_MAX,
} from "../store/views";
import { BoardView } from "./BoardView";
import { CardsView } from "./CardsView";
import { CalendarsDialog } from "./CalendarsDialog";
import { type CalendarSpan, CalendarView } from "./CalendarView";
import { columnsOf, columnType } from "./columns";
import { dayString } from "./dates";
import { GalleryView } from "./GalleryView";
import { ListView } from "./ListView";
import { ContextMenu } from "../components/ContextMenu";
import {
  applyQuick,
  applyView,
  cellsFor,
  type QuickFilters as QuickFilterValues,
  rowColors,
  searchRows,
} from "./query";
import { QuickFilters } from "./QuickFilters";
import { TableView } from "./TableView";
import { useColumnDrag } from "./useColumnDrag";
import { ViewToolbar } from "./ViewToolbar";

const LAYOUT_ICONS = {
  table: IconTable,
  board: IconLayoutKanban,
  list: IconList,
  calendar: IconCalendarMonth,
  gallery: IconLayoutGrid,
} as const;

function layoutName(layout: Layout): string {
  return t(`database.layout.${layout}` as TextId);
}

/**
 * A database's rows in its views: a bar of the views, the shown one's filters and sorts, a row of ad-hoc filters
 * (never saved) with the search, and its layout. Which view
 * is shown is remembered on the device. A database without views shows a table, which becomes a view of its own once
 * it's changed. Views move by dragging them, or from their menus.
 */
export function DatabaseView({
  space,
  database,
  editable,
  inline = false,
}: {
  space: string;
  database: string;
  editable: boolean;
  /** In a page: then Mod+F searches its rows only while the focus is in it, else the page's find has it. */
  inline?: boolean;
}) {
  const store = useStore();
  const data = useLocalQuery((store) => loadDatabase(store, space, database), [space, database]);
  const views = useLocalQuery((store) => listViews(store, space, database), [space, database]);
  const [chosen, setChosen] = useLocalStorage<string | null>({
    key: `sodeli.view.${store.name}.${database}`,
    defaultValue: null,
  });
  // Each calendar view's month or week, on this device.
  const [spans, setSpans] = useLocalStorage<Record<string, CalendarSpan>>({
    key: `sodeli.calendarSpan.${store.name}.${database}`,
    defaultValue: {},
  });
  const [search, setSearch] = useState("");
  // The ad-hoc filters below the toolbar: for this visit only, never saved.
  const [quick, setQuick] = useState<QuickFilterValues>({});
  const [searching, setSearching] = useState(false);
  // Mod+F (shortcuts.ts's find) opens the search, or selects its text again: counted, so that it happens each time.
  const [findRequests, setFindRequests] = useState(0);
  const { ref: focusRef, focused } = useFocusWithin<HTMLDivElement>();
  const box = useRef<HTMLDivElement>(null);
  const boxRef = useMergedRef(focusRef, box);
  // In a page, the database is where one works with the focus in it, or after a click on it where nothing took the
  // focus (the page's editor keeps it then).
  const [clicked, setClicked] = useState(false);
  useEffect(() => {
    if (!inline) return;
    const down = (event: PointerEvent) =>
      setClicked(event.target instanceof Node && (box.current?.contains(event.target) ?? false));
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [inline]);
  useShortcut(
    "find",
    () => {
      setSearching(true);
      setFindRequests((count) => count + 1);
    },
    !inline || focused || clicked,
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  // Calendars are the account's, by CalDAV: not offered through a link, whose space isn't one of the account's.
  const role = useSpaceRole(space);
  const [calendarsOpen, setCalendarsOpen] = useState(false);
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  // A row the top's New added to a table, whose title takes the focus.
  const [addedOnTop, setAddedOnTop] = useState<string | null>(null);
  const viewDrag = useColumnDrag(
    (views ?? []).map((candidate) => candidate.id),
    (id, before, after) => void moveView(store, space, database, id, before, after),
    "x",
  );
  if (!data || !views) return null;

  const view: View = views.find((candidate) => candidate.id === chosen) ??
    views[0] ?? {
      id: "",
      space,
      database,
      name: layoutName("table"),
      layout: "table",
      position: "V",
      deleted: false,
      filters: [],
      sorts: [],
      hidden: [],
      group: null,
      date: null,
      image: null,
      widths: {},
      rowColors: [],
      phoneTable: false,
    };
  const span: CalendarSpan = spans[view.id] === "week" ? "week" : "month";
  // A table on a phone shows its rows as cards, unless the view says otherwise.
  const cards = view.layout === "table" && phone && !view.phoneTable;
  const columns = columnsOf(data);
  const shown = columns.filter((column) => column.kind === "title" || !view.hidden.includes(column.key));
  const rows = searchRows(
    data,
    applyQuick(data, applyView(data, view, columns, language), columns, quick, language),
    columns,
    search,
    language,
  );
  const colors =
    view.layout === "table" || view.layout === "list"
      ? rowColors(data, rows, view.rowColors, columns, language)
      : undefined;

  /** Changes the view, making the table that stands in for none a view first. */
  const change = async (set: Parameters<typeof updateView>[3]) => {
    const id = view.id || (await createView(store, space, database, view.layout, view.name));
    if (!view.id) setChosen(id);
    await updateView(store, space, id, set);
  };
  const add = async (layout: Layout) => {
    // The table that stands in for none stays, as a view of its own.
    if (!view.id) await createView(store, space, database, "table", view.name);
    setChosen(await createView(store, space, database, layout, layoutName(layout)));
  };
  const newRow = async (
    extra: Record<string, CellValue> = {},
    between?: { before: string | null; after: string | null },
  ) => {
    const { title, cells } = cellsFor(view, columns);
    const id = await addRow(store, space, database, { ...cells, ...extra }, between);
    if (title) await renamePage(store, space, id, title);
    return id;
  };

  /**
   * The top's New: in a table, a row above the others, its title to type; elsewhere, cards included, a row as the layout's own New
   * makes it (on a calendar, today), whose page opens.
   */
  const newOnTop = async () => {
    if (view.layout === "table" && !cards) {
      setAddedOnTop(await newRow({}, { before: null, after: rows[0]?.id ?? null }));
      return;
    }
    const day =
      view.layout === "calendar" && date?.kind === "property"
        ? { [date.property.id]: { start: dayString(new Date()), end: null } }
        : {};
    const id = await newRow(day);
    void navigate(pageRoute(space, id));
  };

  const group =
    columns.find((column) => column.key === view.group && columnType(column) === "select") ??
    columns.find((column) => columnType(column) === "select");
  const date =
    columns.find((column) => column.key === view.date && columnType(column) === "date") ??
    columns.find((column) => columnType(column) === "date");
  const image =
    columns.find((column) => column.key === view.image && columnType(column) === "image") ??
    columns.find((column) => columnType(column) === "image");

  return (
    <Stack gap="xs" data-database ref={boxRef}>
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Group gap={2} wrap="wrap" data-views>
          {(views.length ? views : [view]).map((candidate) => {
            const Icon = LAYOUT_ICONS[candidate.layout];
            const active = candidate.id === view.id;
            return (
              <Group
                key={candidate.id || "default"}
                gap={0}
                wrap="nowrap"
                data-view={candidate.name || layoutName(candidate.layout)}
                {...(editable && candidate.id && renaming !== candidate.id ? viewDrag.dragProps(candidate.id) : {})}
                style={{ boxShadow: viewDrag.dropLine(candidate.id), borderRadius: "var(--mantine-radius-sm)" }}
              >
                <ContextMenu
                  disabled={!editable || !candidate.id}
                  items={
                    <ViewMenuItems
                      view={candidate}
                      views={views}
                      onRename={() => {
                        setChosen(candidate.id);
                        setRenaming(candidate.id);
                      }}
                    />
                  }
                >
                  <Button
                    variant={active ? "light" : "subtle"}
                    color={active ? undefined : "gray"}
                    size="xs"
                    leftSection={<Icon size={14} />}
                    onClick={() => setChosen(candidate.id || null)}
                    aria-pressed={active}
                  >
                    {candidate.name || layoutName(candidate.layout)}
                  </Button>
                </ContextMenu>
                {active && editable && candidate.id && (
                  <ViewMenu
                    view={candidate}
                    views={views}
                    renaming={renaming === candidate.id}
                    onRename={(on) => setRenaming(on ? candidate.id : null)}
                  />
                )}
              </Group>
            );
          })}
          {editable && (
            <Menu position="bottom-start">
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t("database.addView")}>
                  <IconPlus size={14} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {LAYOUTS.map((layout) => {
                  const Icon = LAYOUT_ICONS[layout];
                  return (
                    <Menu.Item key={layout} leftSection={<Icon size={16} />} onClick={() => void add(layout)}>
                      {layoutName(layout)}
                    </Menu.Item>
                  );
                })}
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
        <Group gap={4} wrap="nowrap">
          {role && (
            <Tooltip label={t("calendars.title")} withArrow>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={t("calendars.title")}
                onClick={() => setCalendarsOpen(true)}
              >
                <IconCalendarShare size={16} />
              </ActionIcon>
            </Tooltip>
          )}
          <ViewToolbar
            data={data}
            view={view}
            columns={columns}
            editable={editable}
            onChange={(set) => void change(set)}
          />
          {editable && (
            <Button
              size="xs"
              leftSection={<IconPlus size={14} />}
              aria-label={t("database.newRowTop")}
              onClick={() => void newOnTop()}
            >
              {t("database.newRow")}
            </Button>
          )}
        </Group>
      </Group>
      {role && (
        <CalendarsDialog
          opened={calendarsOpen}
          onClose={() => setCalendarsOpen(false)}
          data={data}
          columns={columns}
          editable={editable}
        />
      )}
      <QuickFilters
        columns={columns}
        value={quick}
        onChange={setQuick}
        start={
          view.layout === "calendar" && (
            <SegmentedControl
              size="xs"
              aria-label={t("database.calendarSpan")}
              value={span}
              onChange={(value) => setSpans((all) => ({ ...all, [view.id]: value as CalendarSpan }))}
              data={[
                { value: "month", label: t("database.month") },
                { value: "week", label: t("database.week") },
              ]}
              data-calendar-span
            />
          )
        }
        end={
          <SearchField
            value={search}
            onChange={setSearch}
            open={searching || search !== ""}
            onOpen={setSearching}
            findRequests={findRequests}
          />
        }
      />
      {cards && (
        <CardsView
          data={data}
          columns={shown}
          rows={rows}
          colors={colors}
          editable={editable}
          newRow={() => newRow()}
        />
      )}
      {view.layout === "table" && !cards && (
        <TableView
          data={data}
          columns={shown}
          rows={rows}
          editable={editable}
          newRow={(between) => newRow({}, between)}
          focusRow={addedOnTop}
          colors={colors}
          widths={view.widths}
          onResize={(key, width) => {
            const widths = { ...view.widths };
            if (width === null) delete widths[key];
            else widths[key] = width;
            void change({ widths });
          }}
        />
      )}
      {view.layout === "board" && (
        <BoardView
          data={data}
          group={group}
          columns={shown}
          rows={rows}
          sorted={view.sorts.length > 0}
          editable={editable}
          newRow={newRow}
        />
      )}
      {view.layout === "list" && (
        <ListView data={data} columns={shown} rows={rows} colors={colors} editable={editable} newRow={() => newRow()} />
      )}
      {view.layout === "gallery" && (
        <GalleryView
          data={data}
          image={image}
          columns={shown}
          rows={rows}
          editable={editable}
          newRow={() => newRow()}
        />
      )}
      {view.layout === "calendar" && (
        <CalendarView data={data} date={date} rows={rows} editable={editable} newRow={newRow} span={span} />
      )}
    </Stack>
  );
}

/**
 * The search, for this visit only: a magnifier that opens into a field, which Escape empties and closes. It finds rows
 * by their titles and cells, within the view's filters.
 */
function SearchField({
  value,
  onChange,
  open,
  onOpen,
  findRequests,
}: {
  value: string;
  onChange: (value: string) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** How often Mod+F asked for the search: each time, its text is selected, to type anew. */
  findRequests: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (findRequests > 0) requestAnimationFrame(() => input.current?.select());
  }, [findRequests]);
  if (!open) {
    return (
      <ActionIcon
        variant="subtle"
        color="gray"
        size="sm"
        aria-label={t("database.search")}
        onClick={() => onOpen(true)}
      >
        <IconSearch size={14} />
      </ActionIcon>
    );
  }
  const close = () => {
    onChange("");
    onOpen(false);
  };
  return (
    <TextInput
      ref={input}
      size="xs"
      w={180}
      autoFocus
      value={value}
      placeholder={t("database.search")}
      aria-label={t("database.search")}
      data-database-search
      leftSection={<IconSearch size={14} />}
      rightSection={
        <ActionIcon variant="subtle" color="gray" size="xs" aria-label={t("database.clearSearch")} onClick={close}>
          <IconX size={12} />
        </ActionIcon>
      }
      onChange={(event) => onChange(event.currentTarget.value)}
      onBlur={() => value === "" && onOpen(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    />
  );
}

/** A view's actions, by its dots: rename it (in place), change its layout, delete it. */
function ViewMenu({
  view,
  views,
  renaming,
  onRename,
}: {
  view: View;
  views: View[];
  renaming: boolean;
  onRename: (renaming: boolean) => void;
}) {
  const store = useStore();
  const [name, setName] = useState(view.name);
  if (renaming) {
    const finish = (save: boolean) => {
      onRename(false);
      if (save && name.trim() !== "") void updateView(store, view.space, view.id, { name: name.trim() });
      else setName(view.name);
    };
    return (
      <TextInput
        size="xs"
        w={140}
        autoFocus
        value={name}
        maxLength={VIEW_NAME_MAX}
        aria-label={t("database.viewName")}
        onChange={(event) => setName(event.currentTarget.value)}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") finish(true);
          if (event.key === "Escape") finish(false);
        }}
      />
    );
  }
  return (
    <Menu position="bottom-start">
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t("database.viewActions", { name: view.name })}>
          <IconDots size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <ViewMenuItems view={view} views={views} onRename={() => onRename(true)} />
      </Menu.Dropdown>
    </Menu>
  );
}

/** A view's actions, by its dots or a right-click on it. */
function ViewMenuItems({ view, views, onRename }: { view: View; views: View[]; onRename: () => void }) {
  const store = useStore();
  const index = views.findIndex((candidate) => candidate.id === view.id);
  const move = (by: -1 | 1) => {
    const others = views.filter((candidate) => candidate.id !== view.id);
    const at = index + by;
    void moveView(store, view.space, view.database, view.id, others[at - 1]?.id ?? null, others[at]?.id ?? null);
  };
  return (
    <>
      <Menu.Item leftSection={<IconPencil size={16} />} onClick={onRename}>
        {t("pages.rename")}
      </Menu.Item>
      <Menu.Item leftSection={<IconArrowLeft size={16} />} disabled={index <= 0} onClick={() => move(-1)}>
        {t("database.moveLeft")}
      </Menu.Item>
      <Menu.Item
        leftSection={<IconArrowRight size={16} />}
        disabled={index === -1 || index === views.length - 1}
        onClick={() => move(1)}
      >
        {t("database.moveRight")}
      </Menu.Item>
      <Menu.Label>{t("database.layout")}</Menu.Label>
      {LAYOUTS.map((layout) => {
        const Icon = LAYOUT_ICONS[layout];
        return (
          <Menu.Item
            key={layout}
            leftSection={<Icon size={16} />}
            disabled={layout === view.layout}
            onClick={() => void updateView(store, view.space, view.id, { layout })}
          >
            {layoutName(layout)}
          </Menu.Item>
        );
      })}
      <Menu.Divider />
      <Menu.Item
        color="red"
        leftSection={<IconTrash size={16} />}
        onClick={() => void updateView(store, view.space, view.id, { deleted: true })}
      >
        {t("database.deleteView")}
      </Menu.Item>
    </>
  );
}
