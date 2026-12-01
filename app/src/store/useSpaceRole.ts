import type { StoredSpace } from "./db";
import { useLocalQuery } from "./useStore";

/**
 * The account's role in a space, as the server last said: undefined while it's being read, null for a space not on
 * this device. Readers only read: the app offers them no edits, and the server refuses their pushes.
 */
export function useSpaceRole(space: string): StoredSpace["role"] | null | undefined {
  return useLocalQuery(
    async (store) => (await store.spaces()).find((known) => known.id === space)?.role ?? null,
    [space],
  );
}

/** Whether the account may change the space's pages, as its owner or an editor: false until that's known. */
export function useCanEdit(space: string): boolean {
  return canEdit(useSpaceRole(space));
}

export function canEdit(role: StoredSpace["role"] | null | undefined): boolean {
  return role === "owner" || role === "editor";
}
