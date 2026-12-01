import { pageTitle } from "../components/pageTitle";
import {
  type CellValue,
  type DatabaseData,
  type DateValue,
  type Property,
  type PropertyType,
  readCell,
  type Row,
  TITLE,
} from "../store/databases";
import { formatDateValue } from "./dates";

/**
 * A database's columns as its views show them: its properties with the rows' titles among them, first unless moved,
 * then the relations of other databases shown here in reverse. Each has a key, which views name it by: "title", a
 * property's id, or "r_" and the relation's id.
 */
export type Column =
  | { key: "title"; kind: "title" }
  | { key: string; kind: "property"; property: Property }
  | { key: string; kind: "reverse"; relation: Property };

export const REVERSE = "r_";

export function columnsOf(
  data: Pick<DatabaseData, "properties" | "reverses"> & Partial<Pick<DatabaseData, "titlePosition">>,
): Column[] {
  const properties: Column[] = data.properties.map((property) => ({ key: property.id, kind: "property", property }));
  // Before the properties of the same position, as the order's ties go by id.
  const at = data.titlePosition ? data.properties.findIndex((property) => property.position >= data.titlePosition!) : 0;
  properties.splice(at === -1 ? properties.length : at, 0, { key: TITLE, kind: "title" });
  return [
    ...properties,
    ...data.reverses.map((relation) => ({ key: REVERSE + relation.id, kind: "reverse" as const, relation })),
  ];
}

/** The columns that move, in their order: the rows' titles and the database's own properties (moveColumn). */
export function movableKeys(columns: Column[]): string[] {
  return columns.filter((column) => column.kind !== "reverse").map((column) => column.key);
}

/** What a column holds: a title is text, and a reverse relation a relation. */
export function columnType(column: Column): PropertyType {
  return column.kind === "title" ? "text" : column.kind === "reverse" ? "relation" : column.property.type;
}

export function columnName(column: Column, titleName: string): string {
  if (column.kind === "title") return titleName;
  return column.kind === "property" ? column.property.name : (column.relation.reverse ?? "");
}

/** A row's value in a column. */
export function valueOf(data: Pick<DatabaseData, "reverseCells">, row: Row, column: Column): CellValue {
  if (column.kind === "title") return row.title;
  if (column.kind === "reverse") return data.reverseCells.get(column.relation.id)?.get(row.id) ?? [];
  return readCell(column.property.type, row.cells[column.property.id], column.property);
}

/** The rows a relation's value names, those that exist (outside the trash), in its order. */
export function relatedRows(data: Pick<DatabaseData, "related">, value: CellValue): Row[] {
  return Array.isArray(value)
    ? value.flatMap((id) => (typeof id === "string" ? (data.related.get(id) ?? []) : []))
    : [];
}

/**
 * A value as text: a select's option names, a relation's titles, a date as the language writes it, a checkbox as
 * "true" or "false". For filtering, sorting by text, search and the export.
 */
export function cellText(
  data: Pick<DatabaseData, "related">,
  column: Column,
  value: CellValue,
  locale: string,
): string {
  const type = columnType(column);
  if (value === null) return "";
  switch (type) {
    case "text":
    case "url":
      return String(value);
    case "number":
      return typeof value === "number" ? String(value) : "";
    case "checkbox":
      return value === true ? "true" : "false";
    case "select":
    case "multiSelect": {
      const options = column.kind === "property" ? column.property.options : [];
      const ids = Array.isArray(value) ? value : [String(value)];
      return ids.flatMap((id) => options.find((option) => option.id === id)?.name ?? []).join(", ");
    }
    case "relation":
      return relatedRows(data, value)
        .map((row) => pageTitle(row))
        .join(", ");
    case "date":
      return formatDateValue(value as DateValue, locale);
    case "image":
    case "file":
      return Array.isArray(value)
        ? value.flatMap((file) => (typeof file === "object" ? [file.name] : [])).join(", ")
        : "";
  }
}
