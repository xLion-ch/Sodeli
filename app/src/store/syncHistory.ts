import type { SyncLogEntry } from "./db";
import { getPage, type Page } from "./pages";
import type { LocalStore } from "./store";

/** A change of the sync history, with the page it belongs to, where it belongs to one that's here. */
export interface SyncHistoryEntry extends SyncLogEntry {
  page: Page | undefined;
}

/**
 * The sync history: the last changes this device sent to the server and received from it, the latest first, each with
 * its page: a page's own, a block's, or a database's for its properties and views.
 */
export async function syncHistory(store: LocalStore): Promise<SyncHistoryEntry[]> {
  const pages = new Map<string, Promise<Page | undefined>>();
  const pageOf = async (space: string, id: string) => {
    const key = `${space}/${id}`;
    if (!pages.has(key)) pages.set(key, getPage(store, space, id));
    return pages.get(key)!;
  };
  return Promise.all(
    (await store.syncLog()).map(async (entry) => {
      if (entry.type === "page") return { ...entry, page: await pageOf(entry.space, entry.record) };
      const record = await store.get(entry.space, entry.record);
      const owner = entry.type === "block" ? record?.fields.page : record?.fields.database;
      return { ...entry, page: typeof owner === "string" ? await pageOf(entry.space, owner) : undefined };
    }),
  );
}
