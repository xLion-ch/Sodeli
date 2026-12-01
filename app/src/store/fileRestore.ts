import type { TrashedFile } from "../api/client";
import { loadBlocks } from "./blocks";
import { cellField, type FileRef, listProperties, type Property, readCell } from "./databases";
import { fileUrl } from "./files";
import { newId } from "./ids";
import { positionBetween } from "./position";
import { isFileBlock } from "./serverConfig";
import type { LocalStore } from "./store";

/**
 * Puts a file from the trash back where it was, as an edit on this device, which syncs like any other and can be
 * undone; the server takes the file out of the trash as it arrives. The block that last held it comes back, with the
 * file; a database's row gets it back into a cell (cellFor), and another page (whose cover it was, from before covers
 * went) at its end. Answers the page it's in, or null when it's known nowhere here: then
 * `toPage` puts it into a page of the user's choice.
 */
export async function restoreFile(store: LocalStore, file: TrashedFile): Promise<string | null> {
  const url = fileUrl(file.id);
  const record = file.record === null ? undefined : await store.get(file.space, file.record);
  if (record?.type === "block" && typeof record.fields.page === "string") {
    const props = typeof record.fields.props === "object" && record.fields.props !== null ? record.fields.props : {};
    const kind =
      typeof record.fields.kind === "string" && isFileBlock(record.fields.kind)
        ? record.fields.kind
        : kindOf(file.type);
    await store.write(file.space, record.id, "block", {
      deleted: false,
      kind,
      props: { ...props, url, name: file.name },
    });
    return record.fields.page;
  }
  if (record?.type === "page") {
    const cell = await cellFor(store, file, record.fields.parent);
    if (cell) {
      const files = readCell(cell.type, record.fields[cellField(cell.id)]) as FileRef[];
      if (!files.some((other) => other.url === url)) {
        await store.write(file.space, record.id, "page", {
          [cellField(cell.id)]: [...files, { url, name: file.name }],
        });
      }
      return record.id;
    }
    // Another page's former cover, which pages no longer show: at the end of that page.
    return restoreFileToPage(store, file, record.id);
  }
  return null;
}

/**
 * The cell a file goes back into when a database's row last held it: an image into the database's first image
 * property, anything into its first file property. The server knows only the row, not which field, so this is the
 * best guess; else it goes at the row's end. Null for a page that isn't a row, or a database without such a property.
 */
async function cellFor(store: LocalStore, file: TrashedFile, database: unknown): Promise<Property | undefined> {
  if (typeof database !== "string") return undefined;
  const properties = (await listProperties(store, file.space)).filter(
    (property) => property.database === database && !property.deleted,
  );
  const image = file.type.startsWith("image/");
  return (
    (image ? properties.find((property) => property.type === "image") : undefined) ??
    properties.find((property) => property.type === "file")
  );
}

/** Puts a file from the trash into a page, as a new block at its end, and answers the page. */
export async function restoreFileToPage(store: LocalStore, file: TrashedFile, page: string): Promise<string> {
  const blocks = await loadBlocks(store, file.space, page);
  const last = [...blocks.values()]
    .filter((block) => block.parent === null)
    .map((block) => block.position)
    .sort()
    .at(-1);
  await store.write(file.space, newId(), "block", {
    page,
    parent: null,
    position: positionBetween(last ?? null, null),
    kind: kindOf(file.type),
    props: { url: fileUrl(file.id), name: file.name },
    content: null,
    links: [],
    deleted: false,
  });
  return page;
}

/** The block a file of this type goes into. */
function kindOf(type: string): string {
  const [kind] = type.split("/");
  return kind === "image" || kind === "video" || kind === "audio" ? kind : "file";
}
