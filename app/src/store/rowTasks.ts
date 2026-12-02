import type { DateValue, Property } from "./databases";
import { cellsOf, listProperties, readCell } from "./databases";
import { remindAt } from "./due";
import type { LocalStore } from "./store";

/**
 * A database's rows as tasks: a date property may say that its rows are tasks on their date (`tasks`), which a
 * checkbox property marks done (`done`), and that those not done remind of themselves at their start (`remind`), as a
 * check list item with a due date does. The device keeps the moment in the row's record, `remindAt`, which the server
 * sends its reminders by (Push\Reminders); for a day without a time, at 9:00 here.
 */

/** A date property whose rows are tasks. */
export function isTaskDate(property: Property): boolean {
  return property.type === "date" && property.tasks && !property.deleted;
}

/** Whether a row is done as its task date's property says: its checkbox checked, never without one. */
export function rowDone(property: Property, properties: Property[], cells: Record<string, unknown>): boolean {
  const done = properties.find((other) => other.id === property.done && other.type === "checkbox" && !other.deleted);
  return done !== undefined && readCell("checkbox", cells[done.id]) === true;
}

/** A row's date in a task date property, or null. */
export function rowDate(property: Property, cells: Record<string, unknown>): DateValue | null {
  return readCell("date", cells[property.id]) as DateValue | null;
}

/** A reminder more than a day late isn't sent: a later date of the row's reminds instead. */
const LATE = 86_400_000;

/**
 * When a row reminds of itself, from its database's properties: the first start of a date that reminds and isn't
 * past for more than a day, unless the row is done. Null for none.
 */
export function rowRemindAt(properties: Property[], cells: Record<string, unknown>, now: number): number | null {
  let first: number | null = null;
  for (const property of properties) {
    if (!isTaskDate(property) || !property.remind || rowDone(property, properties, cells)) continue;
    const date = rowDate(property, cells);
    if (date === null) continue;
    const at = remindAt(date.start);
    if (at >= now - LATE && (first === null || at < first)) first = at;
  }
  return first;
}

/**
 * Brings the rows' `remindAt` up to date with their cells and their databases' properties, in the spaces the account
 * may write to: all of them, those of one space, or one database's or one row's. After a cell's or a property's
 * change here, and after changes from elsewhere (another device, a calendar app through CalDAV).
 */
export async function refreshRowReminders(
  store: LocalStore,
  only: { space: string; database?: string; row?: string } | null = null,
): Promise<void> {
  const now = Date.now();
  for (const space of await store.spaces()) {
    if (space.role === "reader" || (only !== null && space.id !== only.space)) continue;
    const properties = (await listProperties(store, space.id)).filter((property) => !property.deleted);
    const byDatabase = new Map<string, Property[]>();
    for (const property of properties) {
      byDatabase.set(property.database, [...(byDatabase.get(property.database) ?? []), property]);
    }
    let rows = (await store.list(space.id, "page")).filter(
      (record) => typeof record.fields.parent === "string" && record.fields.purged !== true,
    );
    if (only?.row) rows = rows.filter((record) => record.id === only.row);
    if (only?.database) rows = rows.filter((record) => record.fields.parent === only.database);
    const writes = rows.flatMap((record) => {
      const ofDatabase = byDatabase.get(record.fields.parent as string) ?? [];
      const at = ofDatabase.length === 0 ? null : rowRemindAt(ofDatabase, cellsOf(record), now);
      const current = typeof record.fields.remindAt === "number" ? record.fields.remindAt : null;
      return at === current ? [] : [{ record: record.id, type: "page", set: { remindAt: at } }];
    });
    if (writes.length > 0) await store.writeMany(space.id, writes);
  }
}
