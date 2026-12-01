import { useCallback, useSyncExternalStore } from "react";
import { listSpaces, type Space } from "./spaces";
import { useLocalQuery, useStore } from "./useStore";

/**
 * The space the sidebar shows, remembered per account on this device (localStorage, a convenience only): the
 * personal one until another is picked, and again when the one picked is gone.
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
