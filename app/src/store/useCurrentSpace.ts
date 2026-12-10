import { useCallback, useSyncExternalStore } from "react";
import { listSpaces, type Space } from "./spaces";
import { useLocalQuery, useStore } from "./useStore";

/**
 * The current space, which new pages without a place of their own go into: the one of the page last opened, or the
 * space last made, remembered per account on this device (localStorage, a convenience only). The personal one until
 * then, and again when that one is gone.
 */
export function useCurrentSpace(): {
  spaces: Space[] | undefined;
  current: Space | undefined;
  select: (space: string) => void;
} {
  const store = useStore();
  const key = `sodeli.space.${store.name}`;
  const spaces = useLocalQuery(listSpaces, []);
  const remembered = useSyncExternalStore(subscribe, () => read(key));

  const select = useCallback((space: string) => write(key, space), [key]);
  const current = spaces?.find((space) => space.id === remembered) ?? spaces?.[0];

  return { spaces, current, select };
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

/** Where the choice is kept when storage is blocked: as long as the page. */
const memory = new Map<string, string>();

function write(key: string, space: string): void {
  memory.set(key, space);
  try {
    localStorage.setItem(key, space);
  } catch {
    // Blocked storage: the memory above keeps it.
  }
  for (const listener of listeners) listener();
}
