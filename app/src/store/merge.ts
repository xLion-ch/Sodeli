import type { StoredRecord } from "./db";

/**
 * A change: some fields of one record, set at a stamp (hlc.ts). Every device applies every change with apply(), in
 * whatever order they arrive and as often as they arrive, and ends with the same record: per field, the value of the
 * change with the latest stamp wins. Deleting a record is setting its field `deleted`, which merges the same way.
 */
export interface Change {
  /** Random, so that the server accepts it once however often it's sent. */
  id: string;
  space: string;
  record: string;
  type: string;
  set: Record<string, unknown>;
  hlc: string;
}

/** The record with the change applied, or null if the change sets nothing newer than what the record has. */
export function apply(record: StoredRecord | undefined, change: Change): StoredRecord | null {
  const next: StoredRecord = record
    ? { ...record, fields: { ...record.fields }, stamps: { ...record.stamps } }
    : { id: change.record, space: change.space, type: change.type, fields: {}, stamps: {} };
  let changed = false;
  for (const [field, value] of Object.entries(change.set)) {
    const stamp = next.stamps[field];
    if (stamp !== undefined && stamp >= change.hlc) continue;
    next.fields[field] = value;
    next.stamps[field] = change.hlc;
    changed = true;
  }
  return changed ? next : null;
}

/** Whether the record is deleted. */
export function isDeleted(record: StoredRecord): boolean {
  return record.fields.deleted === true;
}

/**
 * A record as the server has it, merged into this device's copy, field by field as apply() does: a new device's start
 * (sync.ts). Null if it brings nothing newer.
 */
export function mergeRecord(record: StoredRecord | undefined, theirs: StoredRecord): StoredRecord | null {
  const next: StoredRecord = record
    ? { ...record, fields: { ...record.fields }, stamps: { ...record.stamps } }
    : { ...theirs, fields: {}, stamps: {} };
  let changed = false;
  for (const [field, stamp] of Object.entries(theirs.stamps)) {
    const mine = next.stamps[field];
    if (mine !== undefined && mine >= stamp) continue;
    next.fields[field] = theirs.fields[field];
    next.stamps[field] = stamp;
    changed = true;
  }
  return changed ? next : null;
}
