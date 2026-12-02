import { pageTitle } from "../components/pageTitle";
import { desktop } from "../desktop";
import { remindAt } from "../store/due";
import type { LocalStore } from "../store/store";
import { listTasks } from "../store/tasks";

/** How often the desktop app looks for tasks that fell due. */
const EVERY = 30_000;
/** A reminder more than a day late isn't shown, as the server's aren't sent. */
const LATE = 86_400_000;

/**
 * Tasks' reminders in the desktop app, which has no push service: while a window is open, it looks at the local
 * store's tasks every half minute and shows those that fell due as native notifications, once each (per due time, by
 * account, in localStorage). A click opens the task's page. Off when the settings say so (desktopRemindersOn).
 */
export function startDesktopReminders(store: LocalStore): () => void {
  if (!desktop) return () => {};
  const notify = desktop.notify;
  const key = `sodeli.reminded.${store.name}`;
  let stopped = false;

  const check = async () => {
    if (stopped || !desktopRemindersOn(store.name)) return;
    const now = Date.now();
    const seen = readSeen(key, now);
    for (const task of await listTasks(store)) {
      if (task.checked || task.due === null || !task.remind) continue;
      const at = remindAt(task.due);
      const id = `${task.space}/${task.id}/${at}`;
      if (at > now || at < now - LATE || seen[id] !== undefined) continue;
      seen[id] = at;
      const title = pageTitle(task.page);
      void notify({
        title: task.text || title,
        body: task.text ? title : "",
        path: `/spaces/${task.space}/pages/${task.row?.page.id ?? task.page.id}`,
      }).catch(() => {});
    }
    write(key, JSON.stringify(seen));
  };

  void check();
  const timer = setInterval(() => void check(), EVERY);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

/** Whether the desktop app reminds this account of its tasks: on unless turned off in the settings. */
export function desktopRemindersOn(account: string): boolean {
  return read(`sodeli.desktopReminders.${account}`) !== "off";
}

export function setDesktopRemindersOn(account: string, on: boolean): void {
  write(`sodeli.desktopReminders.${account}`, on ? "on" : "off");
}

/** The reminders shown, by task and time, those of the last two days. */
function readSeen(key: string, now: number): Record<string, number> {
  let seen: Record<string, number> = {};
  try {
    const value: unknown = JSON.parse(read(key) ?? "{}");
    if (typeof value === "object" && value !== null) seen = value as Record<string, number>;
  } catch {
    // Unreadable: start over.
  }
  return Object.fromEntries(Object.entries(seen).filter(([, at]) => typeof at === "number" && at > now - 2 * LATE));
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Blocked storage: the reminders may show again on the next start.
  }
}
