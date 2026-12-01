import { addDays, dayOf, hasTime, instant } from "../database/dates";
import { dueIn, remindAtOf } from "./due";
import { isTrashed, listPages, type Page } from "./pages";
import { blockText } from "./search";
import type { LocalStore } from "./store";

/** A task: a check list item, on a page of one of the account's spaces, outside the trash. */
export interface Task {
  space: string;
  /** Its block's id. */
  id: string;
  page: Page;
  text: string;
  checked: boolean;
  /** Its due date (store/due.ts), or null. */
  due: string | null;
  /** Whether the account may check it: not in a space it only reads. */
  editable: boolean;
}

/** Every space's tasks, as the device has them. */
export async function listTasks(store: LocalStore): Promise<Task[]> {
  const tasks: Task[] = [];
  for (const space of await store.spaces()) {
    const blocks = (await store.list(space.id, "block")).filter(
      (block) => block.fields.kind === "checkListItem" && block.fields.deleted !== true,
    );
    if (blocks.length === 0) continue;
    const pages = await listPages(store, space.id);
    const byId = new Map(pages.map((page) => [page.id, page]));
    const trashed = new Map<string, boolean>();
    for (const block of blocks) {
      const page = byId.get(block.fields.page as string);
      if (!page) continue;
      if (!trashed.has(page.id)) trashed.set(page.id, isTrashed(pages, page.id));
      if (trashed.get(page.id)) continue;
      const props = (block.fields.props ?? {}) as Record<string, unknown>;
      tasks.push({
        space: space.id,
        id: block.id,
        page,
        text: blockText(block.fields.content).trim(),
        checked: props.checked === true,
        due: dueIn(block.fields.content),
        editable: space.role !== "reader",
      });
    }
  }
  return tasks;
}

/** Checks a task or unchecks it, as the editor does: its props, and its reminder with them. */
export async function setTaskChecked(store: LocalStore, space: string, id: string, checked: boolean): Promise<void> {
  const block = await store.get(space, id);
  if (!block || block.fields.kind !== "checkListItem") return;
  const props = { ...((block.fields.props ?? {}) as Record<string, unknown>), checked };
  const remindAt = remindAtOf({ kind: "checkListItem", props, content: block.fields.content });
  await store.write(space, id, "block", { props, remindAt });
}

export type TaskStatus = "open" | "done" | "all";
export type TaskDue = "any" | "overdue" | "today" | "week" | "dated" | "none";
export type TaskSort = "due" | "page" | "text";

export interface TaskFilter {
  status: TaskStatus;
  due: TaskDue;
  /** A space's id, or null for all of them. */
  space: string | null;
  /** Words the task's text or its page's title has. */
  query: string;
  sort: TaskSort;
}

export const DEFAULT_FILTER: TaskFilter = { status: "open", due: "any", space: null, query: "", sort: "due" };

/**
 * The tasks a filter keeps, sorted: by due date (the soonest first, those without one last), by page, or by text.
 * `today` is the local day ("YYYY-MM-DD"), `now` the moment, for what's overdue.
 */
export function filterTasks(tasks: Task[], filter: TaskFilter, today: string, now: number): Task[] {
  const week = addDays(today, 7);
  const words = filter.query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const dueDay = (task: Task) => (task.due === null ? null : dayOf(task.due));
  const kept = tasks.filter((task) => {
    if (filter.status === "open" && task.checked) return false;
    if (filter.status === "done" && !task.checked) return false;
    if (filter.space !== null && task.space !== filter.space) return false;
    const day = dueDay(task);
    if (filter.due === "none" && day !== null) return false;
    if (filter.due !== "any" && filter.due !== "none") {
      if (day === null) return false;
      const overdue = day < today || (hasTime(task.due!) && instant(task.due!).getTime() < now);
      if (filter.due === "overdue" && !overdue) return false;
      if (filter.due === "today" && day > today) return false;
      if (filter.due === "week" && day > week) return false;
    }
    const haystack = `${task.text} ${task.page.title}`.toLocaleLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  const byText = (a: Task, b: Task) => a.text.localeCompare(b.text);
  const byPage = (a: Task, b: Task) => a.page.title.localeCompare(b.page.title) || byText(a, b);
  const byDue = (a: Task, b: Task) => {
    if (a.due === b.due) return byPage(a, b);
    if (a.due === null) return 1;
    if (b.due === null) return -1;
    return instant(a.due).getTime() - instant(b.due).getTime() || byPage(a, b);
  };
  return kept.sort(filter.sort === "due" ? byDue : filter.sort === "page" ? byPage : byText);
}

/** How many open tasks are due today or earlier, as the sidebar counts them. */
export function countDue(tasks: Task[], today: string, now: number): number {
  return filterTasks(tasks, { ...DEFAULT_FILTER, due: "today" }, today, now).length;
}
