import type { Keys } from "./cipher";

/**
 * The keys of the account whose store is open, in memory (keyStore.ts loads them), for what opens sealed things
 * without its store at hand: files and versions as they arrive from the server (api/client.ts, History).
 */
let current: { store: string; keys: Keys } | null = null;

export function setKeys(store: string, keys: Keys | null): void {
  current = keys ? { store, keys } : current?.store === store ? null : current;
}

export function getKeys(): Keys | null {
  return current?.keys ?? null;
}
