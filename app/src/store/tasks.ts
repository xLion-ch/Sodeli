import { addDays, compose, dayOf, daysBetween, hasTime, instant, timeOf } from "../database/dates";
import { cellsOf, type DateValue, listProperties, setCell, updateCell } from "./databases";
import { dueIn, remindAtOf } from "./due";
import { isTrashed, listPages, type Page } from "./pages";
import { isTaskDate, rowDate, rowDone } from "./rowTasks";
import { blockText } from "./search";
import type { LocalStore } from "./store";

/**
 * A task: a check list item, on a page of one of the account's spaces, outside the trash; or a database's row with a
 * date in a property whose rows are tasks (store/rowTasks.ts).
 */
export interface Task {
  space: string;
  /** Its block's id, or its row's and its date property's: "row:property". */
  id: string;
  /** The page it's on: a check list item's, a row's database. */
  page: Page;
  /** A row's: the row, its date's property and the checkbox property that marks it done, if any. */
  row?: { page: Page; property: string; done: string | null };
  /** Whether it reminds of itself when it's due: a check list item does, a row as its property says. */
  remind: boolean;
  text: string;
  checked: boolean;
  /** Its due date (store/due.ts), or null. */
  due: string | null;
  /** Whether the account may check it: not in a space it only reads. */
  editable: boolean;
  /** Whether the account may change its due date: not in a space it only reads. */
  writable: boolean;
}

/** Every space's tasks, as the device has them. */
export async function listTasks(store: LocalStore): Promise<Task[]> {
  const tasks: Task[] = [];
  for (const space of await store.spaces()) {
    const blocks = (await store.list(space.id, "block")).filter(
      (block) => block.fields.kind === "checkListItem" && block.fields.deleted !== true,
    );
    const properties = (await listProperties(store, space.id)).filter((property) => !property.deleted);
    const dates = properties.filter(isTaskDate);
    if (blocks.length === 0 && dates.length === 0) continue;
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
        remind: true,
        editable: space.role !== "reader",
        writable: space.role !== "reader",
      });
    }
    const records =
      dates.length === 0 ? new Map() : new Map((await store.list(space.id, "page")).map((r) => [r.id, r]));
    for (const property of dates) {
      const database = byId.get(property.database);
      if (!database || database.kind !== "database" || isTrashed(pages, database.id)) continue;
      const ofDatabase = properties.filter((other) => other.database === property.database);
      const done = ofDatabase.find((other) => other.id === property.done && other.type === "checkbox") ?? null;
      for (const page of pages) {
        if (page.parent !== database.id || page.deleted) continue;
        const record = records.get(page.id);
        if (!record) continue;
        const cells = cellsOf(record);
        const date = rowDate(property, cells);
        if (date === null) continue;
        tasks.push({
          space: space.id,
          id: `${page.id}:${property.id}`,
          page: database,
          row: { page, property: property.id, done: done?.id ?? null },
          text: page.title.trim(),
          checked: rowDone(property, ofDatabase, cells),
          due: date.start,
          remind: property.remind,
          editable: space.role !== "reader" && done !== null,
          writable: space.role !== "reader",
        });
      }
    }
  }
  return tasks;
}

/** Checks a task or unchecks it: a check list item as the editor does, a row by its checkbox property. */
export async function checkTask(store: LocalStore, task: Task, checked: boolean): Promise<void> {
  if (!task.row) return setTaskChecked(store, task.space, task.id, checked);
  if (task.row.done !== null) await setCell(store, task.space, task.row.page.id, task.row.done, checked);
}

/** Checks a task or unchecks it, as the editor does: its props, and its reminder with them. */
export async function setTaskChecked(store: LocalStore, space: string, id: string, checked: boolean): Promise<void> {
  const block = await store.get(space, id);
  if (!block || block.fields.kind !== "checkListItem") return;
  const props = { ...((block.fields.props ?? {}) as Record<string, unknown>), checked };
  const remindAt = remindAtOf({ kind: "checkListItem", props, content: block.fields.content });
  await store.write(space, id, "block", { props, remindAt });
}

/**
 * Changes a task's due date (store/due.ts), or removes it with null: a check list item's chip, as the editor's picker
 * does, with its reminder; a row's date, its end moved along by as many days as its start.
 */
export async function setTaskDue(store: LocalStore, task: Task, due: string | null): Promise<void> {
  if (task.row) {
    const { page, property } = task.row;
    await updateCell(store, task.space, page.id, property, "date", (current) => {
      if (due === null) return null;
      const end = (current as DateValue | null)?.end ?? null;
      if (end === null || current === null) return { start: due, end: null };
      const days = daysBetween(dayOf((current as DateValue).start), dayOf(due));
      const endTime = hasTime(due) ? (timeOf(end) ?? timeOf(due)) : null;
      return { start: due, end: compose(addDays(dayOf(end), days), endTime) };
    });
    return;
  }
  const block = await store.get(task.space, task.id);
  if (!block || block.fields.kind !== "checkListItem" || !Array.isArray(block.fields.content)) return;
  const items = block.fields.content as { type?: unknown; props?: Record<string, unknown> }[];
  const at = items.findIndex((item) => item?.type === "dueDate");
  let content: unknown[];
  if (due === null) content = items.filter((_, index) => index !== at);
  else if (at === -1) content = [...items, { type: "dueDate", props: { date: due } }];
  else content = items.map((item, index) => (index === at ? { ...item, props: { ...item.props, date: due } } : item));
  const props = (block.fields.props ?? {}) as Record<string, unknown>;
  const remindAt = remindAtOf({ kind: "checkListItem", props, content });
  await store.write(task.space, task.id, "block", { content, remindAt });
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

/** The choices of a filter that the tasks page keeps on the device: all but its words. */
export type SavedTaskFilter = Omit<TaskFilter, "query">;

/** A filter's choices as saved, those that aren't (any more) left as they are by default. */
export function readSavedFilter(saved: unknown): SavedTaskFilter {
  const defaults: SavedTaskFilter = {
    status: DEFAULT_FILTER.status,
    due: DEFAULT_FILTER.due,
    space: DEFAULT_FILTER.space,
    sort: DEFAULT_FILTER.sort,
  };
  if (typeof saved !== "object" || saved === null) return defaults;
  const { status, due, space, sort } = saved as Record<string, unknown>;
  const pick = <T extends string>(value: unknown, values: readonly T[], fallback: T): T =>
    values.includes(value as T) ? (value as T) : fallback;
  return {
    status: pick(status, ["open", "done", "all"], defaults.status),
    due: pick(due, ["any", "overdue", "today", "week", "dated", "none"], defaults.due),
    space: typeof space === "string" ? space : null,
    sort: pick(sort, ["due", "page", "text"], defaults.sort),
  };
}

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
