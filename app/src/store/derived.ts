import { fileIdOf } from "./files";
import { inlineImagesIn } from "./inlineImages";

/**
 * Fields a record carries for the server, derived from those it holds. Every write keeps them up to date
 * (LocalStore.writeMany()), in the same change as what they follow:
 *
 * - `files`: the ids of the files a block (its own, and its text's images) or a row's cells use, for the server's file
 *   trash. Only on records that use files, or did.
 */
export function derivedFields(
  type: string,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
): Record<string, unknown> {
  const derived: Record<string, unknown> = {};
  const set = (field: string, value: unknown, keep: boolean) => {
    const known = before?.[field];
    if (!keep && known === undefined) return;
    if (JSON.stringify(known ?? null) !== JSON.stringify(value)) derived[field] = value;
  };
  if (type === "block" || type === "page") {
    const files =
      type === "page" ? cellFiles(after) : after.deleted === true ? [] : blockFiles(after.props, after.content);
    set("files", files, files.length > 0);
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
