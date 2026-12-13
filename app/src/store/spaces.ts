import type { StoredSpace } from "./db";
import { PAGE_ICON_MAX } from "./pages";
import { inOrder, spacePositions } from "./spaceOrder";
import type { LocalStore } from "./store";

/**
 * A space as the sidebar shows it: its name and its icon, as a page's (`icon:<name>:<colour>`, or an emoji given
 * before), are a record in it, of type "space" and with the space's id, which only its owners change.
 */
export interface Space extends StoredSpace {
  /** Null while it has none: the personal space, until it's renamed. */
  name: string | null;
  icon: string | null;
}

export const SPACE_NAME_MAX = 100;

/**
 * The spaces on this device with their names, in the account's order (spaceOrder.ts), and those it hasn't placed after
 * them, the personal one first, then by name.
 */
export async function listSpaces(store: LocalStore): Promise<Space[]> {
  const spaces = await store.spaces();
  const named = await Promise.all(
    spaces.map(async (space) => {
      const { name, icon } = (await store.get(space.id, space.id))?.fields ?? {};
      return {
        ...space,
        name: typeof name === "string" && name.trim() !== "" ? name : null,
        icon: typeof icon === "string" && icon !== "" ? icon.slice(0, PAGE_ICON_MAX) : null,
      };
    }),
  );
  named.sort(
    (a, b) => Number(b.personal) - Number(a.personal) || (a.name ?? "").localeCompare(b.name ?? "") || compareIds(a, b),
  );
  return inOrder(named, await spacePositions(store));
}

/** Renames a space: a change to its name record, which syncs like any other. */
export async function renameSpace(store: LocalStore, space: string, name: string): Promise<void> {
  await store.write(space, space, "space", { name: cleanSpaceName(name) });
}

/** Sets a space's icon (components/pageIcons.ts's iconValue), or removes it (null). */
export async function setSpaceIcon(store: LocalStore, space: string, icon: string | null): Promise<void> {
  await store.write(space, space, "space", { icon: icon === null ? null : icon.slice(0, PAGE_ICON_MAX) });
}

/** Creates a space, and answers its id. */
export function createSpace(store: LocalStore, name: string): Promise<string> {
  return store.createSpace(cleanSpaceName(name));
}

/** A name as stored: trimmed, and at most SPACE_NAME_MAX characters. */
export function cleanSpaceName(name: string): string {
  return name.trim().slice(0, SPACE_NAME_MAX);
}

function compareIds(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
