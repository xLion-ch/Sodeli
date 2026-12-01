/**
 * Where an editor's inline databases go: the block puts an empty element into the page, and the editor's component
 * renders the database into it through a portal, inside the app's React tree, where Mantine's components and the
 * store work (BlockNote renders blocks outside it).
 */
export class InlineDatabases {
  private slots = new Map<string, { element: HTMLElement; database: string }>();
  private readonly listeners = new Set<() => void>();

  add(block: string, element: HTMLElement, database: string): void {
    this.slots = new Map(this.slots).set(block, { element, database });
    this.emit();
  }

  remove(block: string, element: HTMLElement): void {
    if (this.slots.get(block)?.element !== element) return;
    const next = new Map(this.slots);
    next.delete(block);
    this.slots = next;
    this.emit();
  }

  /** The current slots, replaced, never changed, on every change (for useSyncExternalStore). */
  snapshot(): Map<string, { element: HTMLElement; database: string }> {
    return this.slots;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

const registries = new WeakMap<object, InlineDatabases>();

export function inlineDatabasesOf(editor: object): InlineDatabases | undefined {
  return registries.get(editor);
}

export function setInlineDatabases(editor: object, databases: InlineDatabases): void {
  registries.set(editor, databases);
}
