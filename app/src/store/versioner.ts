import type { LocalStore } from "./store";
import { makeVersion } from "./versions";

/** A version after this long without edits to a page… */
export const VERSION_PAUSE = 2 * 60_000;
/** …and at most this long after the first edit since the last one, while editing goes on. */
export const VERSION_CAP = 10 * 60_000;

interface Timers {
  now: () => number;
  setTimeout: (callback: () => void, delay: number) => unknown;
  clearTimeout: (timer: unknown) => void;
}

/**
 * Makes versions of the pages edited on this device (versions.ts): after VERSION_PAUSE without edits to a page, at
 * least every VERSION_CAP while editing goes on, and just before changes to it from another device are taken in, so
 * that each device's edits are a version of their own. When the app is left, every page edited since its last version
 * gets one at once.
 */
export class Versioner {
  /** The pages edited since their last version, by space and page. */
  private readonly edited = new Map<string, { space: string; page: string; first: number; timer: unknown }>();
  private readonly store: LocalStore;
  private readonly timers: Timers;
  private stopEditing: (() => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    store: LocalStore,
    timers: Timers = {
      now: () => Date.now(),
      setTimeout: (callback, delay) => setTimeout(callback, delay),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    },
  ) {
    this.store = store;
    this.timers = timers;
  }

  start(): void {
    this.stopEditing = this.store.onEdit((space, pages) => {
      for (const page of pages) this.edit(space, page);
    });
    this.store.setBeforePull((space, pages) => this.versionNow(pages.map((page) => ({ space, page }))));
    if (typeof window !== "undefined") window.addEventListener("pagehide", this.leave);
  }

  stop(): void {
    this.stopEditing?.();
    this.store.setBeforePull(null);
    if (typeof window !== "undefined") window.removeEventListener("pagehide", this.leave);
    for (const entry of this.edited.values()) this.timers.clearTimeout(entry.timer);
    this.edited.clear();
  }

  /** Makes the versions due for every page edited since its last version, now. */
  flush(): Promise<void> {
    return this.versionNow([...this.edited.values()]);
  }

  private readonly leave = () => void this.flush();

  private edit(space: string, page: string): void {
    const key = `${space}/${page}`;
    const now = this.timers.now();
    const entry = this.edited.get(key);
    if (entry) this.timers.clearTimeout(entry.timer);
    const first = entry?.first ?? now;
    if (now - first >= VERSION_CAP) {
      void this.versionNow([{ space, page }]);
      return;
    }
    const timer = this.timers.setTimeout(() => void this.versionNow([{ space, page }]), VERSION_PAUSE);
    this.edited.set(key, { space, page, first, timer });
  }

  /** Makes versions of those of the pages that were edited here since their last version, one after the other. */
  private versionNow(pages: { space: string; page: string }[]): Promise<void> {
    const due = pages.filter(({ space, page }) => this.edited.has(`${space}/${page}`));
    for (const { space, page } of due) {
      const key = `${space}/${page}`;
      this.timers.clearTimeout(this.edited.get(key)!.timer);
      this.edited.delete(key);
    }
    const run = this.queue.then(async () => {
      for (const { space, page } of due) await makeVersion(this.store, space, page).catch(() => null);
    });
    this.queue = run;
    return run;
  }
}
