import type { TitlePart } from "../database/calendarTitle";
import type { CellValue, OptionColor } from "./databases";
import { OPTION_COLORS } from "./databases";
import type { StoredRecord } from "./db";
import { compare, POSITION, positionBetween } from "./position";
import type { LocalStore } from "./store";
import { type Filter, isFilter } from "./views";

/**
 * A database's calendars, which calendar apps show by CalDAV (server/src/CalDav/): records of type "calendar", each
 * the rows with a date that pass its filter, as events. They belong to the database and sync with it, the same for
 * every member, as views do; each setting is a field of its own. The server reads them as they are here.
 */
export interface Calendar {
  id: string;
  space: string;
  database: string;
  name: string;
  position: string;
  deleted: boolean;
  /** The date property whose values are the events' dates, by id; null for the database's first. */
  date: string | null;
  /** The conditions a row meets to be an event, as a view's. */
  filters: Filter[];
  /** The events' titles: text and the columns' keys (database/calendarTitle.ts). Empty for the row's name alone. */
  title: TitlePart[];
  /** Cells an event made in a calendar app starts with, by property id, over the filter's "is" conditions. */
  values: Record<string, CellValue>;
  color: OptionColor;
}

export const CALENDAR_NAME_MAX = 200;
export const TITLE_TEXT_MAX = 200;

function toCalendar(record: StoredRecord): Calendar {
  const { database, name, position, deleted, date, filters, title, values, color } = record.fields;
  return {
    id: record.id,
    space: record.space,
    database: typeof database === "string" ? database : "",
    name: typeof name === "string" ? name : "",
    position: typeof position === "string" && POSITION.test(position) ? position : "V",
    deleted: deleted === true,
    date: typeof date === "string" ? date : null,
    filters: Array.isArray(filters) ? filters.filter(isFilter) : [],
    title: Array.isArray(title) ? title.filter(isTitlePart) : [],
    values:
      typeof values === "object" && values !== null && !Array.isArray(values)
        ? (values as Record<string, CellValue>)
        : {},
    color: OPTION_COLORS.includes(color as OptionColor) ? (color as OptionColor) : "teal",
  };
}

function isTitlePart(value: unknown): value is TitlePart {
  if (typeof value === "string") return true;
  return typeof value === "object" && value !== null && typeof (value as { column?: unknown }).column === "string";
}

/** A database's calendars outside the trash, in their order. */
export async function listCalendars(store: LocalStore, space: string, database: string): Promise<Calendar[]> {
  return (await store.list(space, "calendar"))
    .map(toCalendar)
    .filter((calendar) => calendar.database === database && !calendar.deleted)
    .sort(compare);
}

/** Adds a calendar at the end of the database's, of its rows' names alone; answers its id. */
export async function createCalendar(
  store: LocalStore,
  space: string,
  database: string,
  name: string,
  date: string | null,
): Promise<string> {
  const calendars = await listCalendars(store, space, database);
  const color = OPTION_COLORS[(calendars.length + 5) % OPTION_COLORS.length]!;
  return store.create(space, "calendar", {
    database,
    name: name.slice(0, CALENDAR_NAME_MAX),
    date,
    filters: [],
    title: [],
    values: {},
    color,
    position: positionBetween(calendars.at(-1)?.position ?? null, null),
  });
}

export async function updateCalendar(
  store: LocalStore,
  space: string,
  id: string,
  set: Partial<Pick<Calendar, "name" | "date" | "filters" | "title" | "values" | "color" | "deleted">>,
): Promise<void> {
  const fields: Record<string, unknown> = { ...set };
  if (typeof set.name === "string") fields.name = set.name.slice(0, CALENDAR_NAME_MAX);
  if (set.title)
    fields.title = set.title.map((part) => (typeof part === "string" ? part.slice(0, TITLE_TEXT_MAX) : part));
  await store.write(space, id, "calendar", fields);
}

/** A calendar's address, for CalDAV apps that take one calendar at a time; most find them all from the server's address. */
export function calendarAddress(server: string, calendar: Pick<Calendar, "space" | "id">): string {
  return `${server.replace(/\/+$/, "")}/caldav/calendars/${calendar.space}.${calendar.id}/`;
}
