import { useSyncExternalStore } from "react";
import { t } from "../i18n";
import { isTrashed, listPages } from "../store/pages";
import type { LocalStore } from "../store/store";

export interface LinkTarget {
  title: string;
  icon: string | null;
  database: boolean;
  trashed: boolean;
}

/**
 * The titles of a space's pages, kept current from the local store, for the page links in an editor: BlockNote renders
 * its inline content outside the app's React tree, so they read this rather than the store's hooks.
 */
export class PageTitles {
  private titles = new Map<string, LinkTarget>();
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: () => void;
  private readonly store: LocalStore;
  private readonly space: string;

  constructor(store: LocalStore, space: string) {
    this.store = store;
    this.space = space;
    this.unsubscribe = store.subscribe(() => void this.load());
    void this.load();
  }

  /** The page's title and whether it's in the trash; undefined while it's unknown here. */
  get(page: string): LinkTarget | undefined {
    return this.titles.get(page);
  }

  /** The current map, which is replaced, never changed, on every load (for useSyncExternalStore). */
  snapshot(): Map<string, LinkTarget> {
    return this.titles;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.unsubscribe();
    this.listeners.clear();
  }

  private async load(): Promise<void> {
    const pages = await listPages(this.store, this.space);
    const titles = new Map<string, LinkTarget>();
    for (const page of pages)
      titles.set(page.id, {
        title: page.title,
        icon: page.icon,
        database: page.kind === "database",
        trashed: isTrashed(pages, page.id),
      });
    this.titles = titles;
    for (const listener of this.listeners) listener();
  }
}

/** What an editor's page links need: the titles, and opening a page. */
export interface LinkContext {
  titles: PageTitles;
  /** Opens a page, in a tab of its own if asked and there are tabs. */
  open: (page: string, newTab: boolean) => void;
}

const contexts = new WeakMap<object, LinkContext>();

export function setLinkContext(editor: object, context: LinkContext): void {
  contexts.set(editor, context);
}

export function linkContext(editor: object): LinkContext | undefined {
  return contexts.get(editor);
}

const NO_TITLES = new Map<string, LinkTarget>();

/**
 * A page a link in an editor leads to, as it is now (undefined while unknown here), its title as shown, and opening it,
 * in a tab of its own if asked.
 */
export function useLinkTarget(
  editor: object,
  page: string,
): { target: LinkTarget | undefined; title: string; open: (newTab: boolean) => void } {
  const context = linkContext(editor);
  const titles = useSyncExternalStore(
    (listener) => context?.titles.subscribe(listener) ?? (() => {}),
    () => context?.titles.snapshot() ?? NO_TITLES,
  );
  const target = titles.get(page);
  const title = !target ? t("pages.missingTitle") : target.title.trim() === "" ? t("pages.untitled") : target.title;
  return { target, title, open: (newTab) => context?.open(page, newTab) };
}
