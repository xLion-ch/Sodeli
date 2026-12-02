import { aadField, isSealed, openValue, sealValue } from "./cipher";

/**
 * Which of a record's fields an encrypted space seals: every field but the few the server reads, per
 * record type. server/tests/fixtures/plaintext-fields.json holds the same lists, which the server's
 * Sync\Encryption is tested against too.
 *
 * - A page keeps its place in the tree in plaintext, whether it's `plain` (shared by link or a calendar's database,
 *   and not encrypted), the files it uses (`files`, for the file trash), and its reminder (`remindAt`, with its text
 *   sealed by the reminders key in `remindText`).
 * - A block keeps its page and place, whether it's a task (`task`) and done (`checked`), its reminder, and its files.
 * - Properties, views and calendars keep their database and place.
 * - A space keeps nothing; the account's settings and favourites keep everything, as the server reads the settings,
 *   and favourites are only pages' ids.
 */
const PLAIN: Record<string, readonly string[] | "*"> = {
  page: ["parent", "position", "deleted", "purged", "plain", "files", "remindAt", "remindText"],
  block: ["page", "parent", "position", "deleted", "task", "checked", "remindAt", "remindText", "files"],
  property: ["database", "position", "deleted"],
  view: ["database", "position", "deleted"],
  calendar: ["database", "position", "deleted"],
  space: [],
  settings: "*",
  favorite: "*",
};

/** Whether an encrypted space seals this field of a record of this type. */
export function isSealedField(type: string, field: string): boolean {
  const plain = PLAIN[type] ?? [];
  return plain !== "*" && !plain.includes(field);
}

/** The fields of a change, those that are sealed in an encrypted space sealed with the records key. */
export async function sealFields(
  key: CryptoKey,
  space: string,
  record: string,
  type: string,
  set: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const sealed: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(set)) {
    sealed[field] = isSealedField(type, field) ? await sealValue(key, value, aadField(space, record, field)) : value;
  }
  return sealed;
}

/**
 * The fields of a change or a record as they arrive, sealed ones opened. A field that isn't sealed stays as it is: a
 * record of a space that isn't encrypted, or not yet, or a text that only looks sealed. So does one that doesn't open
 * (no key on this device, or another's), which then shows as it is rather than being lost.
 */
export async function openFields(
  key: CryptoKey | null,
  space: string,
  record: string,
  set: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (key === null || !Object.values(set).some(isSealed)) return set;
  const opened: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(set)) {
    if (!isSealed(value)) {
      opened[field] = value;
      continue;
    }
    try {
      opened[field] = await openValue(key, value, aadField(space, record, field));
    } catch {
      opened[field] = value;
    }
  }
  return opened;
}
