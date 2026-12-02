import type { CellValue, DatabaseData, DateValue, PropertyType, Row } from "../store/databases";
import { isEmpty } from "../store/databases";
import type { CSSProperties } from "react";
import type { OptionColor } from "../store/databases";
import type { ColorRule, Filter, FilterOp, Sort, View } from "../store/views";
import { cellText, type Column, columnType, valueOf } from "./columns";
import { dayString, daysOf, instant, relativeDays } from "./dates";

/** The filters each type of column offers, the first its default. */
export const OPS: Record<PropertyType, FilterOp[]> = {
  text: ["contains", "notContains", "is", "isNot", "empty", "notEmpty"],
  url: ["contains", "notContains", "is", "isNot", "empty", "notEmpty"],
  number: ["is", "isNot", "gt", "lt", "empty", "notEmpty"],
  select: ["is", "isNot", "empty", "notEmpty"],
  multiSelect: ["contains", "notContains", "empty", "notEmpty"],
  date: ["is", "before", "after", "empty", "notEmpty"],
  checkbox: ["checked", "unchecked"],
  relation: ["contains", "notContains", "empty", "notEmpty"],
  image: ["notEmpty", "empty"],
  file: ["notEmpty", "empty"],
};

/** Whether a filter's op takes a value. */
export function takesValue(op: FilterOp): boolean {
  return !["empty", "notEmpty", "checked", "unchecked"].includes(op);
}

/** The filters that apply: on a column there is, with a condition its type offers. */
function applicable<T extends Filter>(filters: T[], columns: Column[]): { filter: T; column: Column }[] {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  return filters.flatMap((filter) => {
    const column = byKey.get(filter.column);
    return column && OPS[columnType(column)].includes(filter.op) ? [{ filter, column }] : [];
  });
}

/**
 * The rows a view shows: those that meet all its filters, in its sorts' order, else the database's. Relative dates
 * count from `today` ("YYYY-MM-DD").
 */
export function applyView(
  data: DatabaseData,
  view: Pick<View, "filters" | "sorts">,
  columns: Column[],
  locale: string,
  today: string = dayString(new Date()),
): Row[] {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const filters = applicable(view.filters, columns);
  const sorts = view.sorts.flatMap((sort) => {
    const column = byKey.get(sort.column);
    return column ? [{ sort, column }] : [];
  });
  const rows = data.rows.filter((row) =>
    filters.every(({ filter, column }) => meets(data, column, valueOf(data, row, column), filter, locale, today)),
  );
  if (sorts.length === 0) return rows;
  // Array.prototype.sort is stable: rows that compare equal keep the database's order.
  return rows
    .map((row) => ({ row, keys: sorts.map(({ column }) => sortKey(data, column, valueOf(data, row, column), locale)) }))
    .sort((a, b) => {
      for (const [index, { sort }] of sorts.entries()) {
        const order = compareKeys(a.keys[index]!, b.keys[index]!, sort.direction);
        if (order !== 0) return order;
      }
      return 0;
    })
    .map(({ row }) => row);
}

/**
 * Each row's colour in a view, by its id: that of the first of its rules it meets (relative dates from `today`), for
 * those that meet one.
 */
export function rowColors(
  data: DatabaseData,
  rows: Row[],
  rules: ColorRule[],
  columns: Column[],
  locale: string,
  today: string = dayString(new Date()),
): Map<string, OptionColor> {
  const colors = new Map<string, OptionColor>();
  const usable = applicable(rules, columns).filter(({ filter }) => !lacksValue(filter));
  if (usable.length === 0) return colors;
  for (const row of rows) {
    const rule = usable.find(({ filter, column }) =>
      meets(data, column, valueOf(data, row, column), filter, locale, today),
    );
    if (rule) colors.set(row.id, rule.filter.color);
  }
  return colors;
}

/** A row's background in a colour of the theme's, light in either scheme, where the view colours it. */
export function rowBackground(color: OptionColor | undefined): CSSProperties | undefined {
  return color ? { backgroundColor: `var(--mantine-color-${color}-light)` } : undefined;
}

/** Whether a condition still waits for its value: a filter lets every row through then, a colour colours none. */
function lacksValue(filter: Filter): boolean {
  return takesValue(filter.op) && filter.relative === undefined && (filter.value === null || filter.value === "");
}

function meets(
  data: DatabaseData,
  column: Column,
  value: CellValue,
  filter: Filter,
  locale: string,
  today: string,
): boolean {
  const { op, value: operand } = filter;
  if (op === "empty") return isEmpty(value);
  if (op === "notEmpty") return !isEmpty(value);
  if (op === "checked") return value === true;
  if (op === "unchecked") return value !== true;
  const type = columnType(column);
  if (type === "date" && filter.relative !== undefined) {
    const days = relativeDays(filter.relative, today);
    return days === null || meetsDays(value, op, days);
  }
  // A filter still without a value lets every row through.
  if (operand === null || operand === "") return true;
  switch (type) {
    case "text":
    case "url": {
      const text = (typeof value === "string" ? value : "").toLowerCase();
      const wanted = String(operand).toLowerCase();
      if (op === "contains") return text.includes(wanted);
      if (op === "notContains") return !text.includes(wanted);
      if (op === "is") return text === wanted;
      return text !== wanted;
    }
    case "number": {
      const wanted = Number(operand);
      if (typeof value !== "number") return op === "isNot";
      if (op === "is") return value === wanted;
      if (op === "isNot") return value !== wanted;
      if (op === "gt") return value > wanted;
      return value < wanted;
    }
    case "select":
      return op === "is" ? value === operand : value !== operand;
    case "multiSelect":
    case "relation": {
      const ids = Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];
      return op === "contains" ? ids.includes(String(operand)) : !ids.includes(String(operand));
    }
    case "date":
      return meetsDays(value, op, { first: String(operand), last: String(operand) });
    case "checkbox":
      return cellText(data, column, value, locale) === String(operand);
    case "image":
    case "file":
      // Only "empty" and "not empty", above.
      return true;
  }
}

/** Whether a date is on (overlaps), before or after the days, from `first` to `last`. */
function meetsDays(value: CellValue, op: FilterOp, days: { first: string; last: string }): boolean {
  if (value === null) return false;
  const { first, last } = daysOf(value as DateValue);
  if (op === "is") return first <= days.last && last >= days.first;
  if (op === "before") return first < days.first;
  return last > days.last;
}

type Key = { empty: true } | { empty: false; value: string | number };

function sortKey(data: DatabaseData, column: Column, value: CellValue, locale: string): Key {
  if (isEmpty(value) && columnType(column) !== "checkbox") return { empty: true };
  switch (columnType(column)) {
    case "number":
      return { empty: false, value: value as number };
    case "checkbox":
      return { empty: false, value: value === true ? 1 : 0 };
    case "date":
      return { empty: false, value: instant((value as DateValue).start).getTime() };
    case "select":
    case "multiSelect": {
      const options = column.kind === "property" ? column.property.options : [];
      const first = Array.isArray(value) ? value[0] : value;
      return { empty: false, value: options.findIndex((option) => option.id === first) };
    }
    default:
      return { empty: false, value: cellText(data, column, value, locale).toLocaleLowerCase(locale) };
  }
}

/** Empty values last, whichever the direction. */
function compareKeys(a: Key, b: Key, direction: Sort["direction"]): number {
  if (a.empty || b.empty) return a.empty === b.empty ? 0 : a.empty ? 1 : -1;
  const order =
    typeof a.value === "number" && typeof b.value === "number"
      ? a.value - b.value
      : String(a.value).localeCompare(String(b.value));
  return direction === "asc" ? order : -order;
}

/**
 * The cells a row made in a view starts with, so that it meets the view's filters where one says what to set: an
 * option, a checkbox, a related row, a text.
 */
export function cellsFor(
  view: Pick<View, "filters">,
  columns: Column[],
  today: string = dayString(new Date()),
): { title?: string; cells: Record<string, CellValue> } {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const cells: Record<string, CellValue> = {};
  let title: string | undefined;
  for (const { column: key, op, value, relative } of view.filters) {
    const column = byKey.get(key);
    if (!column || column.kind === "reverse") continue;
    const type = columnType(column);
    if (op === "checked") cells[key] = true;
    if (relative !== undefined && op === "is" && type === "date") {
      // The range's first day: today for this week's or the next days'… that's in it, else its first.
      const days = relativeDays(relative, today);
      if (days) cells[key] = { start: days.first <= today && today <= days.last ? today : days.first, end: null };
      continue;
    }
    if (value === null || value === "") continue;
    if (op === "is" && (type === "text" || type === "url")) {
      if (column.kind === "title") title = String(value);
      else cells[key] = String(value);
    }
    if (op === "is" && type === "select") cells[key] = String(value);
    if (op === "is" && type === "number") cells[key] = Number(value);
    if (op === "contains" && (type === "multiSelect" || type === "relation")) cells[key] = [String(value)];
    if (op === "is" && type === "date") cells[key] = { start: String(value), end: null };
  }
  return { title, cells };
}

/**
 * An ad-hoc filter on one column, for the visit only (the row below a view's toolbar): a text it contains (texts,
 * links, relations' titles, the rows' names), a number's range, options any of which it has, a date range it overlaps,
 * or a checkbox ticked or not (images and files: some or none).
 */
export type QuickFilter =
  | { kind: "text"; text: string }
  | { kind: "range"; min: number | null; max: number | null }
  | { kind: "options"; ids: string[] }
  | { kind: "dates"; from: string | null; to: string | null }
  | { kind: "flag"; on: boolean };

/** The ad-hoc filters set, by column key. */
export type QuickFilters = Record<string, QuickFilter>;

/** Which kind of ad-hoc filter a column takes. */
export function quickKind(column: Column): QuickFilter["kind"] {
  switch (columnType(column)) {
    case "number":
      return "range";
    case "select":
    case "multiSelect":
      return "options";
    case "date":
      return "dates";
    case "checkbox":
    case "image":
    case "file":
      return "flag";
    default:
      return "text";
  }
}

/** Whether an ad-hoc filter filters anything: an empty text, range or choice lets every row through. */
export function quickActive(filter: QuickFilter | undefined): filter is QuickFilter {
  if (!filter) return false;
  switch (filter.kind) {
    case "text":
      return filter.text.trim() !== "";
    case "range":
      return filter.min !== null || filter.max !== null;
    case "options":
      return filter.ids.length > 0;
    case "dates":
      return filter.from !== null || filter.to !== null;
    case "flag":
      return true;
  }
}

/** The rows that meet every ad-hoc filter set. */
export function applyQuick(
  data: DatabaseData,
  rows: Row[],
  columns: Column[],
  quick: QuickFilters,
  locale: string,
): Row[] {
  const active = columns.flatMap((column) => {
    const filter = quick[column.key];
    return quickActive(filter) && filter.kind === quickKind(column) ? [{ column, filter }] : [];
  });
  if (active.length === 0) return rows;
  return rows.filter((row) =>
    active.every(({ column, filter }) => meetsQuick(data, column, valueOf(data, row, column), filter, locale)),
  );
}

function meetsQuick(
  data: DatabaseData,
  column: Column,
  value: CellValue,
  filter: QuickFilter,
  locale: string,
): boolean {
  switch (filter.kind) {
    case "text":
      return cellText(data, column, value, locale)
        .toLocaleLowerCase(locale)
        .includes(filter.text.trim().toLocaleLowerCase(locale));
    case "range":
      return (
        typeof value === "number" &&
        (filter.min === null || value >= filter.min) &&
        (filter.max === null || value <= filter.max)
      );
    case "options": {
      const ids = Array.isArray(value) ? value : value === null ? [] : [value];
      return ids.some((id) => typeof id === "string" && filter.ids.includes(id));
    }
    case "dates": {
      if (value === null) return false;
      const { first, last } = daysOf(value as DateValue);
      return (filter.from === null || last >= filter.from) && (filter.to === null || first <= filter.to);
    }
    case "flag":
      return columnType(column) === "checkbox" ? (value === true) === filter.on : !isEmpty(value) === filter.on;
  }
}

/**
 * The rows a view's search finds: those whose title or cells, as text, hold every word of the query, ignoring case.
 * Checkboxes don't count, since "true" and "false" aren't what anyone searches for.
 */
export function searchRows(data: DatabaseData, rows: Row[], columns: Column[], query: string, locale: string): Row[] {
  const words = query.toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
  if (words.length === 0) return rows;
  const searched = columns.filter((column) => columnType(column) !== "checkbox");
  return rows.filter((row) => {
    const text = searched
      .map((column) => cellText(data, column, valueOf(data, row, column), locale))
      .join("\n")
      .toLocaleLowerCase(locale);
    return words.every((word) => text.includes(word));
  });
}
