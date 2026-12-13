import { loadAccountSettings } from "./accountSettings";
import { personalSpace } from "./favorites";
import type { LocalStore } from "./store";

/**
 * Whether a page hides its completed tasks: the account's own choice for that page, the same on all its devices. Each
 * is a record of type "page-view" in the account's personal space, which no one else reads, as favourites are
 * (favorites.ts), its id from the page's space and the page. A page without a choice of its own follows the account's
 * setting for every page, from before there was one per page.
 */
const TYPE = "page-view";

function recordId(space: string, page: string): string {
  return `v_${space}_${page}`;
}

/** Whether the page hides its checked check list items. False while the device doesn't know the account's space. */
export async function hidesCompletedTasks(store: LocalStore, space: string, page: string): Promise<boolean> {
  const personal = await personalSpace(store);
  if (personal === null) return false;
  const own = (await store.get(personal, recordId(space, page)))?.fields.hideCompletedTasks;
  return typeof own === "boolean" ? own : (await loadAccountSettings(store)).hideCompletedTasks;
}

/** Hides the page's completed tasks, or shows them. False while the device doesn't know where the choice goes. */
export async function setHidesCompletedTasks(
  store: LocalStore,
  space: string,
  page: string,
  hide: boolean,
): Promise<boolean> {
  const personal = await personalSpace(store);
  if (personal === null) return false;
  await store.write(personal, recordId(space, page), TYPE, { space, page, hideCompletedTasks: hide });
  return true;
}
