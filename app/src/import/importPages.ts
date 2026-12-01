import { diff } from "../store/blocks";
import { newId } from "../store/ids";
import { listPages, pageTree } from "../store/pages";
import { positionsBetween } from "../store/position";
import type { LocalStore } from "../store/store";
import {
  type ImportedPage,
  isMarkdown,
  markdownToBlocks,
  pagesFromFiles,
  type ParseMarkdown,
  resolveLink,
} from "./markdownImport";
import { unzip } from "./unzip";

/**
 * Imports Markdown files, ZIPs of them, and folders' files (named by their paths in the folder) into a space, after
 * its last page: their pages, with subpages from the
 * folders and links between them, written to the local store like any edit, so it works offline and syncs. Answers
 * the first page imported, or null when there was nothing to import. Other files aren't imported, but their folders
 * are, as pages; a ZIP within a folder is another file.
 */
export async function importFiles(
  store: LocalStore,
  space: string,
  files: { name: string; data: Uint8Array }[],
  parse: ParseMarkdown,
): Promise<string | null> {
  const texts: { path: string; text: string }[] = [];
  const others: string[] = [];
  const decoder = new TextDecoder();
  for (const file of files) {
    if (/\.zip$/i.test(file.name) && !file.name.includes("/")) {
      for (const entry of await unzip(file.data)) {
        if (isMarkdown(entry.path)) texts.push({ path: entry.path, text: decoder.decode(entry.data) });
        else others.push(entry.path);
      }
    } else if (isMarkdown(file.name)) {
      texts.push({ path: file.name, text: decoder.decode(file.data) });
    } else {
      others.push(file.name);
    }
  }
  const pages = pagesFromFiles(texts, others);
  if (pages.length === 0) return null;

  // Every page's id first, so that links between them can name them.
  const ids = new Map<string, string>();
  const assign = (list: ImportedPage[]) => {
    for (const page of list) {
      ids.set(page.path, newId());
      assign(page.children);
    }
  };
  assign(pages);

  const existing = pageTree(await listPages(store, space));
  const after = existing.at(-1)?.position ?? null;
  const writes: { record: string; type: string; set: Record<string, unknown> }[] = [];
  const write = (list: ImportedPage[], parent: string | null, positions: string[]) => {
    list.forEach((page, index) => {
      const id = ids.get(page.path)!;
      writes.push({
        record: id,
        type: "page",
        set: { title: page.title, icon: page.icon, parent, position: positions[index] },
      });
      if (page.markdown !== null) {
        const blocks = markdownToBlocks(page.markdown, parse, (href) => {
          const target = resolveLink(page.path, href);
          return target === null ? null : (ids.get(target) ?? null);
        });
        for (const block of diff(id, new Map(), blocks).writes) writes.push({ ...block, type: "block" });
      }
      write(page.children, id, positionsBetween(null, null, page.children.length));
    });
  };
  write(pages, null, positionsBetween(after, null, pages.length));
  await store.writeMany(space, writes);
  return ids.get(pages[0]!.path) ?? null;
}
