import { OPTION_COLORS, type OptionColor } from "./databases";
import type { StoredRecord } from "./db";
import { compare, POSITION, positionBetween } from "./position";
import type { LocalStore } from "./store";

/**
 * A database's views: records of type "view", each a layout of its rows with filters, sorts and the columns it
 * hides. They belong to the database and sync with it, the same for everyone; each setting is a field of its own, so
 * that one device changing the filters and another the sorts both keep their edits.
 */

export const LAYOUTS = ["table", "board", "list", "calendar", "gallery"] as const;
export type Layout = (typeof LAYOUTS)[number];

export const FILTER_OPS = [
  "contains",
  "notContains",
  "is",
  "isNot",
  "gt",
  "lt",
  "before",
  "after",
  "empty",
  "notEmpty",
  "checked",
  "unchecked",
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

/** A condition on a column (by its key, columns.ts), all of which a row must meet to show. */
export interface Filter {
  column: string;
  op: FilterOp;
  /** Text, a number, an option's or a row's id, a day ("YYYY-MM-DD"); null for ops that need none. */
  value: string | number | null;
  /**
   * A date's days counted from today, in place of `value`, which is null then (RELATIVE): an older app, or the server,
   * takes it as a condition still without a value, which every row meets. Views only, not calendars.
   */
  relative?: string;
}

/**
 * Days from today: "day:<n>" the day n days on (back if negative), "week:<n>" and "month:<n>" the week (Monday first)
 * or month n on, "next:<n>" today and the n days after it, "past:<n>" the n days before it and today.
 */
export const RELATIVE = /^(?:(?:day|week|month):-?\d{1,4}|(?:next|past):\d{1,4})$/;

/** A row's colour in a table or a list, where it meets the condition; the first of a view's rules that it meets. */
export interface ColorRule extends Filter {
  color: OptionColor;
}

export interface Sort {
  column: string;
  direction: "asc" | "desc";
}

export interface View {
  id: string;
  space: string;
  database: string;
  name: string;
  layout: Layout;
  position: string;
  deleted: boolean;
  filters: Filter[];
  sorts: Sort[];
  /** The columns it doesn't show, by key. */
  hidden: string[];
  /** A board's column to group by: a select's. */
  group: string | null;
  /** A calendar's date column. */
  date: string | null;
  /** A gallery's image column, whose first picture each card shows. */
  image: string | null;
  /** A table's columns' widths in pixels, by key, for those resized. */
  widths: Record<string, number>;
  /** A table's or a list's rows' colours. */
  rowColors: ColorRule[];
  /** Whether a table shows as the table on phones too, rather than its rows as cards (CardsView). */
  phoneTable: boolean;
}

export const VIEW_NAME_MAX = 200;

/** A column's narrowest and widest width, in pixels. */
export const COLUMN_WIDTH_MIN = 60;
export const COLUMN_WIDTH_MAX = 1000;

/** The widths stored, those that are numbers, rounded into their bounds. */
export function readWidths(value: unknown): Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const widths: Record<string, number> = {};
  for (const [key, width] of Object.entries(value as Record<string, unknown>)) {
    if (typeof width !== "number" || !Number.isFinite(width)) continue;
    widths[key] = Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, Math.round(width)));
  }
  return widths;
}

function toView(record: StoredRecord): View {
  const {
    database,
    name,
    layout,
    position,
    deleted,
    filters,
    sorts,
    hidden,
    group,
    date,
    image,
    widths,
    rowColors,
    phoneTable,
  } = record.fields;
  return {
    id: record.id,
    space: record.space,
    database: typeof database === "string" ? database : "",
    name: typeof name === "string" ? name : "",
    layout: LAYOUTS.includes(layout as Layout) ? (layout as Layout) : "table",
    position: typeof position === "string" && POSITION.test(position) ? position : "V",
    deleted: deleted === true,
    filters: Array.isArray(filters) ? filters.filter(isFilter) : [],
    sorts: Array.isArray(sorts) ? sorts.filter(isSort) : [],
    hidden: Array.isArray(hidden) ? hidden.filter((key): key is string => typeof key === "string") : [],
    group: typeof group === "string" ? group : null,
    date: typeof date === "string" ? date : null,
    image: typeof image === "string" ? image : null,
    widths: readWidths(widths),
    rowColors: Array.isArray(rowColors) ? rowColors.filter(isColorRule) : [],
    phoneTable: phoneTable === true,
  };
}

export function isFilter(value: unknown): value is Filter {
  if (typeof value !== "object" || value === null) return false;
  const { column, op, value: operand, relative } = value as Record<string, unknown>;
  return (
    typeof column === "string" &&
    FILTER_OPS.includes(op as FilterOp) &&
    (operand === null || typeof operand === "string" || typeof operand === "number") &&
    (relative === undefined || (typeof relative === "string" && RELATIVE.test(relative)))
  );
}

function isColorRule(value: unknown): value is ColorRule {
  return isFilter(value) && OPTION_COLORS.includes((value as { color?: unknown }).color as OptionColor);
}

function isSort(value: unknown): value is Sort {
  if (typeof value !== "object" || value === null) return false;
  const { column, direction } = value as Record<string, unknown>;
  return typeof column === "string" && (direction === "asc" || direction === "desc");
}

/** A database's views outside the trash, in their order. */
export async function listViews(store: LocalStore, space: string, database: string): Promise<View[]> {
  return (await store.list(space, "view"))
    .map(toView)
    .filter((view) => view.database === database && !view.deleted)
    .sort(compare);
}

/** Adds a view at the end of the database's; answers its id. */
export async function createView(
  store: LocalStore,
  space: string,
  database: string,
  layout: Layout,
  name: string,
): Promise<string> {
  const views = await listViews(store, space, database);
  return store.create(space, "view", {
    database,
    layout,
    name: name.slice(0, VIEW_NAME_MAX),
    position: positionBetween(views.at(-1)?.position ?? null, null),
  });
}

export async function updateView(
  store: LocalStore,
  space: string,
  id: string,
  set: Partial<
    Pick<
      View,
      | "name"
      | "layout"
      | "filters"
      | "sorts"
      | "hidden"
      | "group"
      | "date"
      | "image"
      | "widths"
      | "rowColors"
      | "phoneTable"
      | "deleted"
    >
  >,
): Promise<void> {
  const fields: Record<string, unknown> = { ...set };
  if (typeof set.name === "string") fields.name = set.name.slice(0, VIEW_NAME_MAX);
  await store.write(space, id, "view", fields);
}

/** Moves a view between two others of its database (ids, null for the start or the end). */
export async function moveView(
  store: LocalStore,
  space: string,
  database: string,
  id: string,
  before: string | null,
  after: string | null,
): Promise<void> {
  const views = await listViews(store, space, database);
  const low = views.find((view) => view.id === before)?.position ?? null;
  const high = views.find((view) => view.id === after)?.position ?? null;
  const position =
    low !== null && high !== null && low >= high ? positionBetween(high, null) : positionBetween(low, high);
  await store.write(space, id, "view", { position });
}
