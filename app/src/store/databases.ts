import type { StoredRecord } from "./db";
import { fileIdOf } from "./files";
import { newId } from "./ids";
import { isTrashed, listPages, type Page } from "./pages";
import { compare, POSITION, positionBetween } from "./position";
import { refreshRowReminders } from "./rowTasks";
import type { LocalStore } from "./store";

/**
 * Databases: a database is a page of kind "database", and its rows are the pages whose parent it is, each with its
 * blocks like any page. Its columns are properties, records of type "property" of their own, so that two devices
 * adding or renaming columns both keep their edits. A row keeps each cell in a field of its own, `v_` and the
 * property's id, so that edits to different cells merge too.
 *
 * A cell's value is read as its property's type says, and anything else reads as empty: changing a property's type
 * rewrites nothing, and changing it back finds the values again.
 */

export const PROPERTY_TYPES = [
  "text",
  "number",
  "select",
  "multiSelect",
  "date",
  "checkbox",
  "url",
  "image",
  "file",
  "relation",
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

/** The theme's colours an option can have (theme.ts's palette, by name). */
export const OPTION_COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "violet", "pink"] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];

export interface SelectOption {
  id: string;
  name: string;
  color: OptionColor;
}

export interface Property {
  id: string;
  space: string;
  database: string;
  name: string;
  type: PropertyType;
  position: string;
  deleted: boolean;
  /** A select's or multi-select's options, in order. */
  options: SelectOption[];
  /** A relation's database. */
  target: string | null;
  /** A relation's name in its target database, which shows it in reverse; null if it doesn't. */
  reverse: string | null;
  /** Whether a date's rows are tasks, on their date: in the list of tasks (store/tasks.ts). */
  tasks: boolean;
  /** For a date's rows as tasks: the checkbox property that marks one done, or null for none. */
  done: string | null;
  /** For a date's rows as tasks: whether those not done remind of themselves at their start (store/rowTasks.ts). */
  remind: boolean;
}

/**
 * A date: a day ("2026-11-30"), or a day and a time with its offset from UTC ("2026-11-30T14:30+01:00"), and an end
 * of the same form, or null.
 */
export interface DateValue {
  start: string;
  end: string | null;
}

/** A file in an image's or file's cell: its `sodeli-file:` URL, as a block holds it, and its name. */
export interface FileRef {
  url: string;
  name: string;
}

export type CellValue = string | number | boolean | string[] | FileRef[] | DateValue | null;

/** Whether a property's cells hold files: an image's, shown as pictures, or a file's, shown by their names. */
export function holdsFiles(type: PropertyType): type is "image" | "file" {
  return type === "image" || type === "file";
}

export interface Row extends Page {
  /** Its cells as stored, by property id. */
  cells: Record<string, unknown>;
}

export const PROPERTY_NAME_MAX = 200;
export const OPTION_NAME_MAX = 200;
export const TEXT_MAX = 10_000;
/** A field's name: letters, digits, "_" and "-" (the server's Change::FIELD), and a property's id is 22 of them. */
const CELL = "v_";

export function cellField(property: string): string {
  return CELL + property;
}

/** A row's cells as stored, by property id. */
export function cellsOf(record: StoredRecord): Record<string, unknown> {
  const cells: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(record.fields)) {
    if (field.startsWith(CELL)) cells[field.slice(CELL.length)] = value;
  }
  return cells;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/;

export function isDate(value: unknown): value is string {
  return typeof value === "string" && (DAY.test(value) || DAY_TIME.test(value));
}

/** A cell as its property's type reads it: anything else is empty (null, or [] for lists). */
export function readCell(type: PropertyType, raw: unknown, property?: Property): CellValue {
  switch (type) {
    case "text":
    case "url":
      return typeof raw === "string" ? raw : null;
    case "number":
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    case "checkbox":
      return raw === true;
    case "select":
      return typeof raw === "string" && (!property || property.options.some((option) => option.id === raw))
        ? raw
        : null;
    case "multiSelect":
      return Array.isArray(raw)
        ? raw.filter(
            (id): id is string =>
              typeof id === "string" && (!property || property.options.some((option) => option.id === id)),
          )
        : [];
    case "relation":
      return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
    case "image":
    case "file":
      return Array.isArray(raw)
        ? raw.flatMap((item: unknown) => {
            if (typeof item !== "object" || item === null) return [];
            const { url, name } = item as Record<string, unknown>;
            return fileIdOf(url) !== null ? [{ url: url as string, name: typeof name === "string" ? name : "" }] : [];
          })
        : [];
    case "date": {
      if (typeof raw !== "object" || raw === null) return null;
      const { start, end } = raw as Record<string, unknown>;
      return isDate(start) ? { start, end: isDate(end) ? end : null } : null;
    }
  }
}

/** Whether a cell is empty: no text, no number, unchecked, no option, no date, no related row. */
export function isEmpty(value: CellValue): boolean {
  return value === null || value === "" || value === false || (Array.isArray(value) && value.length === 0);
}

function toProperty(record: StoredRecord): Property {
  const { database, name, type, position, deleted, options, target, reverse, tasks, done, remind } = record.fields;
  return {
    id: record.id,
    space: record.space,
    database: typeof database === "string" ? database : "",
    name: typeof name === "string" ? name : "",
    type: PROPERTY_TYPES.includes(type as PropertyType) ? (type as PropertyType) : "text",
    position: typeof position === "string" && POSITION.test(position) ? position : "V",
    deleted: deleted === true,
    options: Array.isArray(options) ? options.filter(isOption) : [],
    target: typeof target === "string" ? target : null,
    reverse: typeof reverse === "string" ? reverse : null,
    tasks: tasks === true,
    done: typeof done === "string" ? done : null,
    remind: remind === true,
  };
}

function isOption(value: unknown): value is SelectOption {
  if (typeof value !== "object" || value === null) return false;
  const { id, name, color } = value as Record<string, unknown>;
  return typeof id === "string" && typeof name === "string" && OPTION_COLORS.includes(color as OptionColor);
}

/** A space's properties, of every database, those deleted included. */
export async function listProperties(store: LocalStore, space: string): Promise<Property[]> {
  return (await store.list(space, "property")).map(toProperty);
}

/** A database's rows outside the trash, in their order. */
export function rowsOf(pages: Page[], records: Map<string, StoredRecord>, database: string): Row[] {
  return pages
    .filter((page) => page.parent === database && !page.deleted)
    .sort(compare)
    .map((page) => ({ ...page, cells: cellsOf(records.get(page.id)!) }));
}

/** Everything a database's views show: itself, its columns, its rows, and the rows its relations point to. */
export interface DatabaseData {
  database: Page;
  /** Its properties outside the trash, in their order. */
  properties: Property[];
  /**
   * Where the rows' titles go among the properties, a position as theirs (`titlePosition` of the database's record),
   * or null for before them all.
   */
  titlePosition: string | null;
  /** Relations of other databases (or this one) shown here in reverse. */
  reverses: Property[];
  rows: Row[];
  /** Rows of other databases, by id, that relations here and reverses name: for their titles. */
  related: Map<string, Row>;
  /** For each reverse relation's id: per row here, the ids of the rows there that name it. */
  reverseCells: Map<string, Map<string, string[]>>;
  /** The space's databases outside the trash, for a relation's target. */
  databases: Page[];
}

/** A database's data, or undefined if it isn't one (or isn't here yet). */
export async function loadDatabase(store: LocalStore, space: string, id: string): Promise<DatabaseData | undefined> {
  const [pageRecords, properties] = await Promise.all([store.list(space, "page"), listProperties(store, space)]);
  const records = new Map(pageRecords.map((record) => [record.id, record]));
  const pages = await listPages(store, space);
  const database = pages.find((page) => page.id === id);
  if (!database || database.kind !== "database") return undefined;
  const live = properties.filter((property) => !property.deleted);
  const own = live.filter((property) => property.database === id).sort(compare);
  const reverses = live
    .filter((property) => property.type === "relation" && property.target === id && property.reverse !== null)
    .sort((a, b) => compare(a, b));
  const rows = rowsOf(pages, records, id);
  const related = new Map<string, Row>();
  const databases = pages.filter((page) => page.kind === "database" && !isTrashed(pages, page.id));
  const rowsByDatabase = new Map<string, Row[]>();
  const rowsIn = (database: string) => {
    let list = rowsByDatabase.get(database);
    if (!list) rowsByDatabase.set(database, (list = rowsOf(pages, records, database)));
    return list;
  };
  for (const property of own) {
    if (property.type === "relation" && property.target)
      for (const row of rowsIn(property.target)) related.set(row.id, row);
  }
  const reverseCells = new Map<string, Map<string, string[]>>();
  for (const relation of reverses) {
    const cells = new Map<string, string[]>();
    for (const source of rowsIn(relation.database)) {
      related.set(source.id, source);
      for (const target of readCell("relation", source.cells[relation.id]) as string[]) {
        const list = cells.get(target) ?? [];
        list.push(source.id);
        cells.set(target, list);
      }
    }
    reverseCells.set(relation.id, cells);
  }
  const titlePosition = records.get(id)?.fields.titlePosition;
  return {
    database,
    properties: own,
    titlePosition: typeof titlePosition === "string" && POSITION.test(titlePosition) ? titlePosition : null,
    reverses,
    rows,
    related,
    reverseCells,
    databases,
  };
}

/** Creates a database, an untitled page of kind "database", at the end of `parent`'s subpages; answers its id. */
export async function createDatabase(store: LocalStore, space: string, parent: string | null): Promise<string> {
  const pages = await listPages(store, space);
  const siblings = pages.filter((page) => !page.deleted && page.parent === parent).sort(compare);
  return store.create(space, "page", {
    title: "",
    kind: "database",
    parent,
    position: positionBetween(siblings.at(-1)?.position ?? null, null),
  });
}

/** Adds a row at the end of the database, or between two rows (ids, null for the start or the end). */
export async function addRow(
  store: LocalStore,
  space: string,
  database: string,
  cells: Record<string, CellValue> = {},
  between?: { before: string | null; after: string | null },
): Promise<string> {
  const pages = await listPages(store, space);
  const rows = pages.filter((page) => page.parent === database && !page.deleted).sort(compare);
  const before = between ? rows.find((row) => row.id === between.before) : rows.at(-1);
  const after = between ? rows.find((row) => row.id === between.after) : undefined;
  const set: Record<string, unknown> = {
    title: "",
    parent: database,
    position: positionBetween(before?.position ?? null, after?.position ?? null),
  };
  for (const [property, value] of Object.entries(cells)) set[cellField(property)] = value;
  return store.create(space, "page", set);
}

/** Moves a row between two others of its database (ids, null for the start or the end). */
export async function moveRow(
  store: LocalStore,
  space: string,
  row: string,
  before: string | null,
  after: string | null,
): Promise<void> {
  const pages = await listPages(store, space);
  const byId = new Map(pages.map((page) => [page.id, page]));
  const low = before !== null ? byId.get(before) : undefined;
  const high = after !== null ? byId.get(after) : undefined;
  const position =
    low && high && low.position >= high.position
      ? positionBetween(high.position, null)
      : positionBetween(low?.position ?? null, high?.position ?? null);
  await store.write(space, row, "page", { position });
}

export async function setCell(
  store: LocalStore,
  space: string,
  row: string,
  property: string,
  value: CellValue,
): Promise<void> {
  await store.write(space, row, "page", {
    [cellField(property)]: typeof value === "string" ? value.slice(0, TEXT_MAX) : value,
  });
  // A date or a checkbox may change when the row reminds of itself.
  await refreshRowReminders(store, { space, row });
}

/** Updates in turn, so that each reads what the one before wrote. */
let updates: Promise<unknown> = Promise.resolve();

/**
 * Changes a cell from its value in the store as the change is written, not as it was last shown: a change made
 * before the store's last one came back to the screen builds on it, rather than putting back what was there before.
 */
export function updateCell(
  store: LocalStore,
  space: string,
  row: string,
  property: string,
  type: PropertyType,
  change: (current: CellValue) => CellValue,
): Promise<void> {
  const run = updates.then(async () => {
    const record = await store.get(space, row);
    await setCell(store, space, row, property, change(readCell(type, record?.fields[cellField(property)])));
  });
  updates = run.catch(() => undefined);
  return run;
}

/**
 * Adds or removes a link between two rows of a relation, from either side: the relation's own cell holds it, in the
 * row of the relation's database.
 */
export async function setRelated(
  store: LocalStore,
  space: string,
  relation: Property,
  source: string,
  target: string,
  related: boolean,
): Promise<void> {
  const record = await store.get(space, source);
  const current = readCell("relation", record?.fields[cellField(relation.id)]) as string[];
  const next = related ? [...current.filter((id) => id !== target), target] : current.filter((id) => id !== target);
  await setCell(store, space, source, relation.id, next);
}

/** Adds a property at the end of the database's columns; answers its id. */
export async function addProperty(
  store: LocalStore,
  space: string,
  database: string,
  name: string,
  type: PropertyType,
): Promise<string> {
  const properties = (await listProperties(store, space))
    .filter((property) => property.database === database && !property.deleted)
    .sort(compare);
  return store.create(space, "property", {
    database,
    name: name.slice(0, PROPERTY_NAME_MAX),
    type,
    position: positionBetween(properties.at(-1)?.position ?? null, null),
  });
}

/** Sets some of a property's settings. */
export async function updateProperty(
  store: LocalStore,
  space: string,
  id: string,
  set: Partial<
    Pick<Property, "name" | "type" | "options" | "target" | "reverse" | "deleted" | "tasks" | "done" | "remind">
  >,
): Promise<void> {
  const fields: Record<string, unknown> = { ...set };
  if (typeof set.name === "string") fields.name = set.name.slice(0, PROPERTY_NAME_MAX);
  if (typeof set.reverse === "string") fields.reverse = set.reverse.slice(0, PROPERTY_NAME_MAX);
  if (set.options)
    fields.options = set.options.map((option) => ({ ...option, name: option.name.slice(0, OPTION_NAME_MAX) }));
  await store.write(space, id, "property", fields);
  if (["type", "deleted", "tasks", "done", "remind"].some((key) => key in set)) {
    const database = (await store.get(space, id))?.fields.database;
    if (typeof database === "string") await refreshRowReminders(store, { space, database });
  }
}

/** The key of the rows' titles among a database's columns (database/columns.ts), which moves as properties do. */
export const TITLE = "title";

/**
 * Moves a column of a database, one of its properties or the rows' titles (TITLE), between two others (their keys,
 * null for the start or the end). The titles' place is a position among the properties', kept in the database's
 * record, so that the titles can go after some properties.
 */
export async function moveColumn(
  store: LocalStore,
  space: string,
  database: string,
  key: string,
  before: string | null,
  after: string | null,
): Promise<void> {
  const data = await loadDatabase(store, space, database);
  if (!data) return;
  let titlePosition = data.titlePosition;
  // The titles first had no place of their own: they get one before the properties when another goes beside them.
  if (titlePosition === null && key !== TITLE && (before === TITLE || after === TITLE)) {
    titlePosition = positionBetween(null, data.properties[0]?.position ?? null);
    await store.write(space, database, "page", { titlePosition });
  }
  const positionOf = (column: string | null) =>
    column === TITLE ? titlePosition : (data.properties.find((property) => property.id === column)?.position ?? null);
  const low = before === null ? null : positionOf(before);
  const high = after === null ? null : positionOf(after);
  const position =
    low !== null && high !== null && low >= high ? positionBetween(high, null) : positionBetween(low, high);
  if (key === TITLE) await store.write(space, database, "page", { titlePosition: position });
  else await store.write(space, key, "property", { position });
}

/** A select's options with one of them moved right after another (`before`), or first for null. */
export function moveOption(options: SelectOption[], id: string, before: string | null): SelectOption[] {
  const moved = options.find((option) => option.id === id);
  if (!moved) return options;
  const others = options.filter((option) => option.id !== id);
  const at = before === null ? 0 : others.findIndex((option) => option.id === before) + 1;
  return [...others.slice(0, at), moved, ...others.slice(at)];
}

/** A new option for a select or multi-select, with the next colour of the list after those taken. */
export function newOption(name: string, options: SelectOption[]): SelectOption {
  const color = OPTION_COLORS[(options.length + 1) % OPTION_COLORS.length]!;
  return { id: newId(), name: name.trim().slice(0, OPTION_NAME_MAX), color };
}
