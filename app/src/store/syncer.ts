import { OfflineError } from "../api/client";
import { refreshRowReminders } from "./rowTasks";
import type { LocalStore } from "./store";
import { fetchImages, lockedSpaces, pull, push, pushFiles, pushVersions, type SyncServer } from "./sync";

const RETRY_FIRST = 5_000;
const RETRY_MAX = 5 * 60_000;
const POLL = 3 * 60_000;

/**
 * Where the sync stands, for the UI: syncing, synced, changes waiting to be pushed, files waiting because the server
 * has no room for them (`noRoom` of them), encrypted spaces waiting for the account's key on this device (locked),
 * offline (the server can't be reached), or failed (it refused or broke). `lastSynced` is when a sync last went through.
 */
export interface SyncStatus {
  kind: "syncing" | "synced" | "waiting" | "full" | "locked" | "offline" | "error";
  pending: number;
  noRoom: number;
  /** How many encrypted spaces wait for the key here. */
  locked: number;
  lastSynced: number | null;
}

/**
 * Runs the sync in the background, so that nothing in the UI waits for it: a push shortly after every write, and a
 * push and pull (then the images that other devices' pages hold) on launch, when the browser comes back online, when the app gets the focus, and every three minutes
 * (a shared webspace has no WebSockets to tell). After a failure it tries again and again, waiting longer each time,
 * up to five minutes. One tab of the app syncs at a time (Web Locks), since they share the
 * store.
 */
export class Syncer {
  private readonly store: LocalStore;
  private readonly server: SyncServer;
  private readonly delay: number;
  private readonly retryFirst: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry: number;
  private running: Promise<void> | null = null;
  private again = false;
  /** Whether the next run pulls too, not only pushes. */
  private pullToo = false;
  /** Whether images may be missing on this device: at first, and while some couldn't be fetched. */
  private imagesDue = true;
  private readonly poll: number;
  private stopped = false;
  private readonly cleanups: (() => void)[] = [];
  private readonly listeners = new Set<() => void>();
  private failure: "offline" | "error" | null = null;
  private pending = 0;
  private noRoom = 0;
  private lockedSpaces = 0;
  private lastSynced: number | null = null;
  private current: SyncStatus = { kind: "synced", pending: 0, noRoom: 0, locked: 0, lastSynced: null };

  constructor(
    store: LocalStore,
    server: SyncServer,
    {
      delay = 1_000,
      retryFirst = RETRY_FIRST,
      poll = POLL,
    }: { delay?: number; retryFirst?: number; poll?: number } = {},
  ) {
    this.poll = poll;
    this.store = store;
    this.server = server;
    this.delay = delay;
    this.retryFirst = retryFirst;
    this.retry = retryFirst;
  }

  start(): void {
    this.cleanups.push(
      this.store.subscribe(() => {
        this.schedule(this.delay, "push");
        void this.countPending();
      }),
    );
    void this.countPending();
    if (typeof window !== "undefined") {
      const now = () => this.schedule(0);
      const visible = () => {
        if (document.visibilityState === "visible") this.schedule(0);
      };
      window.addEventListener("online", now);
      window.addEventListener("focus", now);
      document.addEventListener("visibilitychange", visible);
      this.cleanups.push(() => {
        window.removeEventListener("online", now);
        window.removeEventListener("focus", now);
        document.removeEventListener("visibilitychange", visible);
      });
    }
    const poll = setInterval(() => this.schedule(0), this.poll);
    this.cleanups.push(() => clearInterval(poll));
    this.schedule(0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }

  status(): SyncStatus {
    return this.current;
  }

  /** Calls `listener` whenever the status changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Syncs now (only pushes for "push"), or right after the sync under way. */
  sync(what: "push" | "all" = "all"): Promise<void> {
    if (what === "all") this.pullToo = true;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.locked(() => this.run()).finally(() => {
      this.running = null;
      this.update();
      if (this.again && !this.stopped) {
        this.again = false;
        void this.sync("push");
      }
    });
    this.update();
    return this.running;
  }

  private schedule(delay: number, what: "push" | "all" = "all"): void {
    if (this.stopped) return;
    if (what === "all") this.pullToo = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.sync("push");
    }, delay);
  }

  private async run(): Promise<void> {
    try {
      // Changes refused for good: their space starts over from the server's records, now.
      if ((await push(this.store, this.server)).refused) this.pullToo = true;
      this.lockedSpaces = (await lockedSpaces(this.store)).length;
      this.noRoom = (await pushFiles(this.store, this.server)).noRoom;
      await pushVersions(this.store, this.server);
      if (this.pullToo) {
        this.pullToo = false;
        const pulled = await pull(this.store, this.server);
        // Rows changed elsewhere may remind of themselves at another time, or not any more.
        if (pulled > 0) await refreshRowReminders(this.store);
        // Other devices' pages may hold images this one doesn't have.
        if (pulled > 0 || this.imagesDue) this.imagesDue = (await fetchImages(this.store, this.server)).missing > 0;
        this.lockedSpaces = (await lockedSpaces(this.store)).length;
      }
      this.retry = this.retryFirst;
      this.failure = null;
      this.lastSynced = Date.now();
    } catch (error) {
      // Offline, or the server failed: try again later, waiting longer each time.
      this.failure = error instanceof OfflineError ? "offline" : "error";
      this.pullToo = true;
      this.schedule(this.retry);
      this.retry = Math.min(this.retry * 2, RETRY_MAX);
    }
  }

  private async countPending(): Promise<void> {
    try {
      this.pending = await this.store.pending();
    } catch {
      return; // Closed.
    }
    this.update();
  }

  private update(): void {
    const kind = this.running
      ? "syncing"
      : (this.failure ??
        (this.lockedSpaces > 0 ? "locked" : this.noRoom > 0 ? "full" : this.pending > 0 ? "waiting" : "synced"));
    const next: SyncStatus = {
      kind,
      pending: this.pending,
      noRoom: this.noRoom,
      locked: this.lockedSpaces,
      lastSynced: this.lastSynced,
    };
    if (
      next.kind === this.current.kind &&
      next.pending === this.current.pending &&
      next.noRoom === this.current.noRoom &&
      next.locked === this.current.locked &&
      next.lastSynced === this.current.lastSynced
    ) {
      return;
    }
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  /** Runs `work` while no other tab syncs. If one does, it tries again shortly. */
  private async locked(work: () => Promise<void>): Promise<void> {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) return work();
    await locks.request(`${this.store.name}-sync`, { ifAvailable: true }, async (lock) => {
      if (lock) await work();
      else this.schedule(this.delay);
    });
  }
}
