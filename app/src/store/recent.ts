import { parse } from "./hlc";
import { isTrashed, listPages, type Page } from "./pages";
import type { LocalStore } from "./store";

/** A page, and when it was last edited, in milliseconds. */
export interface RecentPage {
  page: Page;
  editedAt: number;
}

/**
 * The pages of every space last edited, by anyone, the latest first: when a page was last edited is the latest stamp
 * of its record or of its blocks' records, on this device. Pages in the trash are left out.
 */
export async function recentPages(store: LocalStore, count: number): Promise<RecentPage[]> {
  if (count <= 0) return [];
  const recent: (RecentPage & { stamp: string })[] = [];
  for (const space of await store.spaces()) {
    const latest = new Map<string, string>();
    const note = (page: string, stamps: Record<string, string>) => {
      for (const stamp of Object.values(stamps)) {
        const known = latest.get(page);
        if (known === undefined || stamp > known) latest.set(page, stamp);
      }
    };
    for (const block of await store.list(space.id, "block")) {
      if (typeof block.fields.page === "string") note(block.fields.page, block.stamps);
    }
    const records = await store.list(space.id, "page");
    for (const record of records) note(record.id, record.stamps);
    const pages = await listPages(store, space.id);
    for (const page of pages) {
      const stamp = latest.get(page.id);
      if (stamp === undefined || isTrashed(pages, page.id)) continue;
      recent.push({ page, editedAt: parse(stamp).wall, stamp });
    }
  }
  // Stamps order changes as the sync does, those of the same millisecond too.
  return recent
    .sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0))
    .slice(0, count)
    .map(({ page, editedAt }) => ({ page, editedAt }));
}
