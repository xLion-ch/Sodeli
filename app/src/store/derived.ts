import { fileIdOf } from "./files";
import { inlineImagesIn } from "./inlineImages";

/**
 * Fields a record carries in plaintext for the server, derived from those it holds, which an encrypted space seals
 * (crypto/records.ts). Every write keeps them up to date (LocalStore.writeMany()), encrypted or not,
 * in the same change as what they follow:
 *
 * - `files`: the ids of the files a block (its own, and its text's images) or a row's cells use, for the server's file
 *   trash. Only on records that use files, or did.
 * - `task` and `checked`: whether a block is a check list item, and checked, for its reminder. Only on tasks, or
 *   blocks that were.
 * - `plain`: a new page under a plain one (shared by link, or a calendar's database) is plain too.
 */
export function derivedFields(
  type: string,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
  parentPlain: boolean,
): Record<string, unknown> {
  const derived: Record<string, unknown> = {};
  const set = (field: string, value: unknown, keep: boolean) => {
    const known = before?.[field];
    if (!keep && known === undefined) return;
    if (JSON.stringify(known ?? null) !== JSON.stringify(value)) derived[field] = value;
  };
  if (type === "block") {
    const files = after.deleted === true ? [] : blockFiles(after.props, after.content);
    set("files", files, files.length > 0);
    const task = after.kind === "checkListItem";
    set("task", task ? true : null, task);
    const props = after.props as { checked?: unknown } | null | undefined;
    set("checked", task ? props?.checked === true : null, task);
  } else if (type === "page") {
    const files = cellFiles(after);
    set("files", files, files.length > 0);
    if (before === undefined && parentPlain && after.plain === undefined) derived.plain = true;
  }
  return derived;
}

/** A block's file, and those of the images in its text. */
function blockFiles(props: unknown, content: unknown): string[] {
  const ids = new Set<string>();
  for (const url of [
    (props as { url?: unknown } | null | undefined)?.url,
    ...inlineImagesIn(content).map((image) => image.url),
  ]) {
    const id = fileIdOf(url);
    if (id !== null) ids.add(id);
  }
  return [...ids];
}

/** The files in a row's cells: `v_` fields that are lists of files, each {url, name}. */
function cellFiles(fields: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  for (const [field, value] of Object.entries(fields)) {
    if (!field.startsWith("v_") || !Array.isArray(value)) continue;
    for (const file of value) {
      const id = fileIdOf((file as { url?: unknown } | null)?.url);
      if (id !== null) ids.add(id);
    }
  }
  return [...ids];
}

/** Whether a field's value says plain: `plain` may hold true, or, in time, a reason. */
export function isPlainValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false && value !== "" && value !== 0;
}
