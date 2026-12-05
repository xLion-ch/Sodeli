import { diff, type EditorBlock } from "./blocks";
import { newId } from "./ids";
import { createPage, PAGE_TITLE_MAX, renamePage } from "./pages";
import type { LocalStore } from "./store";

/** What another app shared into Sodeli (the manifest's share target): any of a title, text and a link. */
export interface Shared {
  title?: string;
  text?: string;
  url?: string;
}

const LINK = /^https?:\/\/\S+$/i;

/**
 * The page a share makes: its title the one shared, else the text's first line, else the link's host; its text a
 * paragraph a line, a line that's a link a link, and the link after them, unless the text has it already.
 */
export function sharedPage(shared: Shared): { title: string; blocks: EditorBlock[] } {
  const text = (shared.text ?? "").trim();
  const url = (shared.url ?? "").trim();
  const lines = text === "" ? [] : text.split(/\r?\n/).map((line) => line.trim());
  if (LINK.test(url) && !lines.includes(url)) lines.push(url);
  const host = LINK.test(url) ? new URL(url).host : "";
  const title = (shared.title?.trim() || lines.find((line) => line !== "" && !LINK.test(line)) || host || url).slice(
    0,
    PAGE_TITLE_MAX,
  );
  const blocks = lines.map((line): EditorBlock => ({
    id: newId(),
    type: "paragraph",
    props: {},
    content: LINK.test(line)
      ? [{ type: "link", href: line, content: [{ type: "text", text: line, styles: {} }] }]
      : line === ""
        ? []
        : [{ type: "text", text: line, styles: {} }],
    children: [],
  }));
  return { title, blocks };
}

/** Makes the page a share describes, at the end of `parent`'s subpages (null: the space's top), and answers its id. */
export async function createSharedPage(
  store: LocalStore,
  space: string,
  parent: string | null,
  shared: Shared,
): Promise<string> {
  const { title, blocks } = sharedPage(shared);
  const id = await createPage(store, space, parent);
  if (title !== "") await renamePage(store, space, id, title);
  const { writes } = diff(id, new Map(), blocks);
  await store.writeMany(
    space,
    writes.map(({ record, set }) => ({ record, type: "block", set })),
  );
  return id;
}
