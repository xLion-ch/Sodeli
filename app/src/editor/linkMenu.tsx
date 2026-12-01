import { insertOrUpdateBlockForSlashMenu } from "@blocknote/core";
import type { DefaultReactSuggestionItem } from "@blocknote/react";
import type { Page } from "../store/pages";
import { PlainPageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { isTrashed, listPages } from "../store/pages";
import type { LocalStore } from "../store/store";
import type { Schema } from "./schema";

/** At most this many pages in the menu: typing narrows it down. */
const LIMIT = 10;

/**
 * What typing "@" offers: the space's pages outside the trash whose title has what's typed after it, the current page
 * left out. Picking one puts a link to it into the text.
 */
export async function linkMenuItems(
  editor: Schema["BlockNoteEditor"],
  store: LocalStore,
  space: string,
  current: string,
  query: string,
): Promise<DefaultReactSuggestionItem[]> {
  return (await matchingPages(store, space, current, query)).map((page) =>
    item(page, () => editor.insertInlineContent([{ type: "pageLink", props: { page: page.id } }, " "])),
  );
}

/** The pages typing "[[" (or the slash menu's "Link to page") offers, as "@" does; picking one makes a block of it. */
export async function linkBlockMenuItems(
  editor: Schema["BlockNoteEditor"],
  store: LocalStore,
  space: string,
  current: string,
  query: string,
): Promise<DefaultReactSuggestionItem[]> {
  return (await matchingPages(store, space, current, query)).map((page) =>
    item(page, () => void insertOrUpdateBlockForSlashMenu(editor, { type: "linkToPage", props: { page: page.id } })),
  );
}

async function matchingPages(store: LocalStore, space: string, current: string, query: string): Promise<Page[]> {
  const pages = await listPages(store, space);
  const needle = query.trim().toLocaleLowerCase();
  return pages
    .filter((page) => page.id !== current && !isTrashed(pages, page.id))
    .filter((page) => pageTitle(page).toLocaleLowerCase().includes(needle))
    .sort((a, b) => pageTitle(a).localeCompare(pageTitle(b)))
    .slice(0, LIMIT);
}

function item(page: Page, onItemClick: () => void): DefaultReactSuggestionItem {
  return {
    title: pageTitle(page),
    icon: <PlainPageIcon icon={page.icon} size={20} database={page.kind === "database"} />,
    onItemClick,
  };
}
