import {
  type BlockState,
  type EditorBlock,
  loadBlocks,
  saveDocument,
  type StoredBlock,
  toDocument,
} from "../store/blocks";
import type { LocalStore } from "../store/store";
import type { Schema } from "./schema";

/** How long the editor gathers keystrokes before it saves them to the local store. */
export const SAVE_DELAY = 300;

/**
 * An open page's two ways to the local store, and through it to the sync. Out: every change in the editor is saved a
 * moment later (and at once when the page is left or hidden), as changes to the blocks that changed. In: when the
 * page's blocks change in the store from elsewhere (another tab, or another device through the sync), the editor
 * takes them in, block by block where it can, so that the cursor stays where it is.
 *
 * Saves and refreshes run one at a time, in order, each from the state the one before left: `state` is always what the
 * store holds of the page as far as this editor knows, so that each change is written once.
 */
export class PageSync {
  private state: BlockState;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  /** Saves queued or running. */
  private saving = 0;
  private queue: Promise<void> = Promise.resolve();
  private readonly store: LocalStore;
  private readonly space: string;
  private readonly page: string;
  private readonly editor: Schema["BlockNoteEditor"];

  constructor(store: LocalStore, space: string, page: string, initial: BlockState, editor: Schema["BlockNoteEditor"]) {
    this.store = store;
    this.space = space;
    this.page = page;
    this.state = initial;
    this.editor = editor;
  }

  /** The editor changed: save it soon. */
  changed(): void {
    this.dirty = true;
    this.timer ??= setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /** Saves what the editor has that isn't saved yet, now. */
  flush(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return this.queue;
    this.dirty = false;
    // The document as it is now, compared once the save before has finished.
    const document = this.document();
    this.saving++;
    return this.enqueue(async () => {
      try {
        this.state = await saveDocument(this.store, this.space, this.page, this.state, document);
      } finally {
        this.saving--;
        // Saved for sure: a journal written as the page was hidden (but not unloaded) has done its work.
        if (this.saving === 0 && !this.dirty) forgetJournal(this.store, this.space, this.page);
      }
    });
  }

  /**
   * The page is going away (pagehide): what isn't saved yet, or is being saved, goes into localStorage at once, since
   * the saves' IndexedDB work may not get to run before the page is gone. The store applies it as it next opens
   * (recoverJournals), and a save that finishes meanwhile, if the page stays after all, removes it.
   */
  leave(): void {
    if (this.dirty || this.saving > 0) writeJournal(this.store, this.space, this.page, this.document());
    void this.flush();
  }

  /**
   * The store changed: takes in what changed of the page's blocks from elsewhere. What's typed here and not saved yet
   * is saved first, so that it's merged rather than overwritten.
   */
  refresh(): Promise<void> {
    void this.flush();
    return this.enqueue(async () => {
      const stored = await loadBlocks(this.store, this.space, this.page);
      const changed = changedBlocks(this.state, stored);
      if (changed.length === 0) return;
      this.state = stored;
      this.apply(stored, new Set(changed));
    });
  }

  /** Puts the stored blocks into the editor: only the blocks that changed, unless blocks came, went or moved. */
  private apply(stored: BlockState, changed: Set<string>): void {
    const editor = this.editor;
    const document = toDocument(stored);
    if (sameStructure(document, this.document())) {
      editor.transact(() => {
        for (const block of flatten(document)) {
          if (!changed.has(block.id)) continue;
          editor.updateBlock(block.id, {
            type: block.type,
            props: block.props,
            ...(block.content !== undefined ? { content: block.content } : {}),
          } as Schema["PartialBlock"]);
        }
      });
      return;
    }
    // Blocks came, went or moved: the whole document, with the cursor put back into its block if it's still there.
    let cursor: string | null = null;
    try {
      cursor = editor.getTextCursorPosition().block.id;
    } catch {
      // No cursor in the editor.
    }
    const blocks = document.length > 0 ? document : [{ type: "paragraph", props: {}, children: [] }];
    editor.replaceBlocks(editor.document, blocks as unknown as Schema["PartialBlock"][]);
    if (cursor !== null && stored.has(cursor) && editor.isFocused()) {
      try {
        editor.setTextCursorPosition(cursor, "end");
      } catch {
        // A block without text, such as a divider.
      }
    }
  }

  private document(): EditorBlock[] {
    return this.editor.document as unknown as EditorBlock[];
  }

  /** Runs `work` after everything queued before it; a failure doesn't stop what comes after. */
  private enqueue(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(work).catch(() => {});
    return this.queue;
  }
}

/** The pages open in editors now, so that a logout saves what's typed before it counts what isn't synced. */
const openPages = new Set<PageSync>();

/** Notes a page as open, until the function it answers is called. */
export function trackOpenPage(sync: PageSync): () => void {
  openPages.add(sync);
  return () => openPages.delete(sync);
}

/** Saves what the open pages have that isn't saved yet, and waits for their saves to finish. */
export async function flushOpenPages(): Promise<void> {
  await Promise.all([...openPages].map((sync) => sync.flush()));
}

/** Journals are localStorage keys of the store (store/accountKeys.ts): a logout deletes those left. */
const JOURNAL = "sodeli.unsaved.";

function journalKey(store: LocalStore, space: string, page: string): string {
  return `${JOURNAL}${store.name}.${JSON.stringify([space, page])}`;
}

function writeJournal(store: LocalStore, space: string, page: string, document: EditorBlock[]): void {
  try {
    localStorage.setItem(journalKey(store, space, page), JSON.stringify(document));
  } catch {
    // No localStorage, or it's full: the save in flight is all there is.
  }
}

function forgetJournal(store: LocalStore, space: string, page: string): void {
  try {
    localStorage.removeItem(journalKey(store, space, page));
  } catch {
    // No localStorage.
  }
}

/**
 * Saves the pages whose last edits went into the journal as they were left (PageSync.leave), against what the store
 * holds of them now, and forgets the journal. Run as the store opens, before anything shows or syncs.
 */
export async function recoverJournals(store: LocalStore): Promise<void> {
  const prefix = `${JOURNAL}${store.name}.`;
  let keys: string[];
  try {
    keys = Object.keys(localStorage).filter((key) => key.startsWith(prefix));
  } catch {
    return;
  }
  for (const key of keys) {
    try {
      const [space, page] = JSON.parse(key.slice(prefix.length)) as [unknown, unknown];
      const document = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
      if (typeof space === "string" && typeof page === "string" && Array.isArray(document)) {
        const stored = await loadBlocks(store, space, page);
        await saveDocument(store, space, page, stored, document as EditorBlock[]);
      }
    } catch (error) {
      console.error(error);
    }
    localStorage.removeItem(key);
  }
}

/** The ids of the blocks that differ between two states, those that came or went included. */
export function changedBlocks(before: BlockState, after: BlockState): string[] {
  const ids = new Set([...before.keys(), ...after.keys()]);
  return [...ids].filter((id) => {
    const a = before.get(id);
    const b = after.get(id);
    return !a || !b || !sameBlock(a, b);
  });
}

function sameBlock(a: StoredBlock, b: StoredBlock): boolean {
  return (
    a.parent === b.parent &&
    a.position === b.position &&
    a.kind === b.kind &&
    JSON.stringify(a.props) === JSON.stringify(b.props) &&
    JSON.stringify(a.content) === JSON.stringify(b.content)
  );
}

/** Whether two documents have the same blocks, nested and ordered the same: then only their insides differ. */
export function sameStructure(a: EditorBlock[], b: EditorBlock[]): boolean {
  return (
    a.length === b.length &&
    a.every((block, index) => block.id === b[index]!.id && sameStructure(block.children, b[index]!.children))
  );
}

function flatten(blocks: EditorBlock[]): EditorBlock[] {
  return blocks.flatMap((block) => [block, ...flatten(block.children)]);
}
