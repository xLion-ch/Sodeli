import { useSyncExternalStore } from "react";

/**
 * What a table of contents' block has from the page's editor around it (PageEditor), which BlockNote renders apart
 * from it: opening its settings' dialog, and whether the page numbers its headings, as it then numbers its entries.
 */
export interface TocContext {
  /** Null where the page can't be changed. */
  openSettings: ((block: string) => void) | null;
  numberHeadings: boolean;
}

const NONE: TocContext = { openSettings: null, numberHeadings: false };

interface Entry {
  value: TocContext;
  listeners: Set<() => void>;
}

const contexts = new WeakMap<object, Entry>();

function entryOf(editor: object): Entry {
  let entry = contexts.get(editor);
  if (!entry) {
    entry = { value: NONE, listeners: new Set() };
    contexts.set(editor, entry);
  }
  return entry;
}

/** Sets the editor's context, from an effect: its blocks render again where it changed. */
export function setTocContext(editor: object, value: TocContext): void {
  const entry = entryOf(editor);
  if (entry.value.openSettings === value.openSettings && entry.value.numberHeadings === value.numberHeadings) return;
  entry.value = value;
  for (const listener of entry.listeners) listener();
}

export function useTocContext(editor: object): TocContext {
  const entry = entryOf(editor);
  return useSyncExternalStore(
    (listener) => {
      entry.listeners.add(listener);
      return () => void entry.listeners.delete(listener);
    },
    () => entry.value,
  );
}
