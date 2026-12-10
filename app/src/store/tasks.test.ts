import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { compose } from "../database/dates";
import { saveDocument, type EditorBlock, loadBlocks } from "./blocks";
import { deleteDatabase } from "./db";
import { createPage, renamePage, type Page, trashPage } from "./pages";
import { LocalStore } from "./store";
import { addProperty, addRow, createDatabase, setCell, updateProperty } from "./databases";
import {
  checkTask,
  countDue,
  DEFAULT_FILTER,
  filterTasks,
  listTasks,
  readSavedFilter,
  setTaskChecked,
  setTaskDue,
  type Task,
} from "./tasks";

const NAME = "sodeli-tasks-test";
const SPACE = "space-id-0000000000000";
let store: LocalStore;

afterEach(async () => {
  store?.close();
  await deleteDatabase(NAME);
});

function task(id: string, text: string, checked: boolean, date: string | null): EditorBlock {
  return {
    id,
    type: "checkListItem",
    props: { checked },
    content: [{ type: "text", text, styles: {} }, ...(date ? [{ type: "dueDate", props: { date } }] : [])],
    children: [],
  };
}

describe("tasks", () => {
  it("lists every space's check list items outside the trash, and checks them", async () => {
    store = await LocalStore.openNamed(NAME);
    await store.updateSpaces([{ id: SPACE, role: "owner", personal: true }]);
    const list = await createPage(store, SPACE, null);
    await renamePage(store, SPACE, list, "Groceries");
    await saveDocument(store, SPACE, list, await loadBlocks(store, SPACE, list), [
      task("t1", "Milk ", false, "2026-12-05"),
      { id: "p1", type: "paragraph", props: {}, content: [], children: [] },
      task("t2", "Bread", true, null),
    ]);
    const gone = await createPage(store, SPACE, null);
    await saveDocument(store, SPACE, gone, await loadBlocks(store, SPACE, gone), [task("t3", "Old", false, null)]);
    await trashPage(store, SPACE, gone);

    const tasks = await listTasks(store);
    expect(tasks.map(({ id, text, checked, due, editable }) => ({ id, text, checked, due, editable }))).toEqual([
      { id: "t1", text: "Milk", checked: false, due: "2026-12-05", editable: true },
      { id: "t2", text: "Bread", checked: true, due: null, editable: true },
    ]);
    expect(tasks[0]!.page.title).toBe("Groceries");

    await setTaskChecked(store, SPACE, "t1", true);
    expect((await store.get(SPACE, "t1"))!.fields).toMatchObject({ props: { checked: true }, remindAt: null });
    await setTaskChecked(store, SPACE, "t1", false);
    expect((await store.get(SPACE, "t1"))!.fields.remindAt).toBe(new Date(2026, 11, 5, 9).getTime());
  });

  it("changes a check list item's due date, and its reminder with it, or removes it", async () => {
    store = await LocalStore.openNamed(NAME);
    await store.updateSpaces([{ id: SPACE, role: "owner", personal: true }]);
    const list = await createPage(store, SPACE, null);
    await saveDocument(store, SPACE, list, await loadBlocks(store, SPACE, list), [
      task("t1", "Milk ", false, "2026-12-05"),
    ]);
    const [milk] = await listTasks(store);
    const due = compose("2026-12-07", "14:30");
    await setTaskDue(store, milk!, due);
    const fields = (await store.get(SPACE, "t1"))!.fields;
    expect(fields.content).toEqual([
      { type: "text", text: "Milk ", styles: {} },
      { type: "dueDate", props: { date: due } },
    ]);
    expect(fields.remindAt).toBe(new Date(2026, 11, 7, 14, 30).getTime());
    expect((await listTasks(store))[0]!.due).toBe(due);

    await setTaskDue(store, milk!, null);
    expect((await store.get(SPACE, "t1"))!.fields).toMatchObject({
      content: [{ type: "text", text: "Milk ", styles: {} }],
      remindAt: null,
    });
  });

  it("lists a database's rows with a date as tasks where its property says so, and reminds of them", async () => {
    store = await LocalStore.openNamed(NAME);
    await store.updateSpaces([{ id: SPACE, role: "owner", personal: true }]);
    const database = await createDatabase(store, SPACE, null);
    await renamePage(store, SPACE, database, "Meetings");
    const when = await addProperty(store, SPACE, database, "When", "date");
    const done = await addProperty(store, SPACE, database, "Done", "checkbox");
    const planning = await addRow(store, SPACE, database);
    await renamePage(store, SPACE, planning, "Planning");
    const undated = await addRow(store, SPACE, database);
    const start = compose("2099-03-01", "09:00");
    await setCell(store, SPACE, planning, when, { start, end: compose("2099-03-01", "12:00") });
    await setCell(store, SPACE, undated, done, true);
    expect(await listTasks(store)).toEqual([]);

    await updateProperty(store, SPACE, when, { tasks: true });
    const tasks = await listTasks(store);
    expect(tasks).toHaveLength(1);
    let row = tasks[0];
    expect(row).toMatchObject({ id: `${planning}:${when}`, text: "Planning", due: start, checked: false });
    expect(row).toMatchObject({ remind: false, editable: false, row: { property: when, done: null } });
    expect(row!.page.title).toBe("Meetings");
    expect((await store.get(SPACE, planning))!.fields.remindAt).toBeUndefined();

    // Done by a checkbox, and reminding at the start.
    await updateProperty(store, SPACE, when, { done, remind: true });
    row = (await listTasks(store))[0];
    expect(row).toMatchObject({ remind: true, editable: true, checked: false });
    expect((await store.get(SPACE, planning))!.fields.remindAt).toBe(new Date(2099, 2, 1, 9).getTime());
    await checkTask(store, row!, true);
    expect((await store.get(SPACE, planning))!.fields).toMatchObject({ [`v_${done}`]: true, remindAt: null });
    expect((await listTasks(store))[0]!.checked).toBe(true);

    // A day without a time reminds at 9:00 that day, and not any more once the property doesn't.
    await checkTask(store, row!, false);
    await setCell(store, SPACE, planning, when, { start: "2099-03-02", end: null });
    expect((await store.get(SPACE, planning))!.fields.remindAt).toBe(new Date(2099, 2, 2, 9).getTime());
    await updateProperty(store, SPACE, when, { remind: false });
    expect((await store.get(SPACE, planning))!.fields.remindAt).toBeNull();

    // Its date changed from the tasks, its end moved along.
    await setCell(store, SPACE, planning, when, { start, end: compose("2099-03-02", "12:00") });
    await setTaskDue(store, (await listTasks(store))[0]!, compose("2099-03-05", "10:00"));
    expect((await store.get(SPACE, planning))!.fields[`v_${when}`]).toEqual({
      start: compose("2099-03-05", "10:00"),
      end: compose("2099-03-06", "12:00"),
    });
  });

  it("reads a saved filter's choices, the defaults for anything else", () => {
    const defaults = { status: "open", due: "any", space: null, sort: "due" };
    expect(readSavedFilter(null)).toEqual(defaults);
    expect(readSavedFilter("open")).toEqual(defaults);
    expect(readSavedFilter({ status: "done", due: "week", space: "s1", sort: "text", query: "milk" })).toEqual({
      status: "done",
      due: "week",
      space: "s1",
      sort: "text",
    });
    expect(readSavedFilter({ status: "later", due: 3, space: 4, sort: null })).toEqual(defaults);
  });

  it("filters by status, due date, space and words, and sorts", () => {
    const page = (title: string) => ({ id: title, title }) as Page;
    const make = (id: string, due: string | null, checked = false, space = "a", title = "P"): Task => ({
      space,
      id,
      page: page(title),
      text: id,
      checked,
      due,
      remind: true,
      editable: true,
      writable: true,
    });
    const tasks = [
      make("later", "2026-12-20"),
      make("none", null),
      make("past", "2026-12-01"),
      make("earlier today", compose("2026-12-05", "08:00")),
      make("today", "2026-12-05"),
      make("week", "2026-12-10", false, "b", "Other"),
      make("done", "2026-12-01", true),
    ];
    const now = new Date(2026, 11, 5, 12).getTime();
    const ids = (filter: Partial<typeof DEFAULT_FILTER>) =>
      filterTasks(tasks, { ...DEFAULT_FILTER, ...filter }, "2026-12-05", now).map((task) => task.id);

    expect(ids({})).toEqual(["past", "today", "earlier today", "week", "later", "none"]);
    expect(ids({ status: "done" })).toEqual(["done"]);
    expect(ids({ status: "all", due: "overdue" })).toEqual(["done", "past", "earlier today"]);
    expect(ids({ due: "today" })).toEqual(["past", "today", "earlier today"]);
    expect(ids({ due: "week" })).toEqual(["past", "today", "earlier today", "week"]);
    expect(ids({ due: "none" })).toEqual(["none"]);
    expect(ids({ due: "dated" })).toEqual(["past", "today", "earlier today", "week", "later"]);
    expect(ids({ space: "b" })).toEqual(["week"]);
    expect(ids({ query: "other" })).toEqual(["week"]);
    expect(countDue(tasks, "2026-12-05", now)).toBe(3);
    expect(ids({ sort: "text" })).toEqual(["earlier today", "later", "none", "past", "today", "week"]);
  });
});
