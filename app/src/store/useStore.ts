import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { LocalStore } from "./store";
import type { Syncer, SyncStatus } from "./syncer";

export const StoreContext = createContext<{ store: LocalStore; syncer: Syncer } | null>(null);

/** The account's local store, inside StoreProvider. */
export function useStore(): LocalStore {
  return useStoreContext().store;
}

/** The background sync, inside StoreProvider. */
export function useSyncer(): Syncer {
  return useStoreContext().syncer;
}

/** Where the sync stands, kept current. */
export function useSyncStatus(): SyncStatus {
  const syncer = useSyncer();
  return useSyncExternalStore(
    (listener) => syncer.subscribe(listener),
    () => syncer.status(),
  );
}

function useStoreContext(): { store: LocalStore; syncer: Syncer } {
  const context = useContext(StoreContext);
  if (!context) throw new Error("Used outside StoreProvider");
  return context;
}

/**
 * Reads from the local store, and again after every write to it, here or in another tab. Undefined until the first
 * read answers, which takes a moment, but never the network, and again while the deps change: never what was read
 * for other deps, such as the page before the one opened.
 */
export function useLocalQuery<T>(read: (store: LocalStore) => Promise<T>, deps: readonly unknown[]): T | undefined {
  const store = useStore();
  const [answer, setAnswer] = useState<{ deps: readonly unknown[]; value: T }>();

  useEffect(() => {
    let current = true;
    const run = () =>
      void read(store).then((value) => {
        if (current) setAnswer({ deps, value });
      });
    run();
    const unsubscribe = store.subscribe(run);
    return () => {
      current = false;
      unsubscribe();
    };
    // The caller names what the read depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, ...deps]);

  return answer && sameDeps(answer.deps, deps) ? answer.value : undefined;
}

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
}
