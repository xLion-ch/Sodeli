import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import sharedFilters from "../../../server/tests/fixtures/calendar-filters.json?raw";
import {
  addProperty,
  addRow,
  createDatabase,
  type DatabaseData,
  loadDatabase,
  newOption,
  updateProperty,
} from "../store/databases";
import { deleteDatabase } from "../store/db";
import { LocalStore } from "../store/store";
import { createView, type Filter, listViews, moveView, updateView } from "../store/views";
import { columnsOf } from "./columns";
import {
  applyQuick,
  applyView,
  cellsFor,
  quickActive,
  quickKind,
  type QuickFilters,
  rowColors,
  searchRows,
} from "./query";

const NAME = "sodeli-query-test";
const SPACE = "space";
let store: LocalStore;
let data: DatabaseData;
let ids: { status: string; done: string; due: string; estimate: string; todo: string; doing: string };

beforeEach(async () => {
  store = await LocalStore.openNamed(NAME);
  const database = await createDatabase(store, SPACE, null);
  const status = await addProperty(store, SPACE, database, "Status", "select");
  const todo = newOption("To do", []);
  const doing = newOption("Doing", [todo]);
  await updateProperty(store, SPACE, status, { options: [todo, doing] });
  const done = await addProperty(store, SPACE, database, "Done", "checkbox");
  const due = await addProperty(store, SPACE, database, "Due", "date");
  const estimate = await addProperty(store, SPACE, database, "Estimate", "number");
  ids = { status, done, due, estimate, todo: todo.id, doing: doing.id };
  const rows: [string, Record<string, unknown>][] = [
    ["Plant tulips", { [status]: doing.id, [due]: { start: "2026-11-30", end: "2026-12-02" }, [estimate]: 3 }],
    ["Prune roses", { [status]: todo.id, [done]: true, [estimate]: 1 }],
    ["Water", { [due]: { start: "2026-11-20", end: null }, [estimate]: 10 }],
  ];
  for (const [title, cells] of rows) {
    const id = await addRow(store, SPACE, database, cells as never);
    await store.write(SPACE, id, "page", { title });
  }
  data = (await loadDatabase(store, SPACE, database))!;
});

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

function titles(view: Parameters<typeof applyView>[1]): string[] {
  return applyView(data, view, columnsOf(data), "en").map((row) => row.title);
}

describe("views", () => {
  it("shows the rows that meet every filter", () => {
    expect(titles({ filters: [{ column: "title", op: "contains", value: "R" }], sorts: [] })).toEqual([
      "Prune roses",
      "Water",
    ]);
    expect(titles({ filters: [{ column: ids.status, op: "is", value: ids.doing }], sorts: [] })).toEqual([
      "Plant tulips",
    ]);
    expect(titles({ filters: [{ column: ids.status, op: "empty", value: null }], sorts: [] })).toEqual(["Water"]);
    expect(titles({ filters: [{ column: ids.done, op: "unchecked", value: null }], sorts: [] })).toEqual([
      "Plant tulips",
      "Water",
    ]);
    expect(titles({ filters: [{ column: ids.estimate, op: "gt", value: 2 }], sorts: [] })).toEqual([
      "Plant tulips",
      "Water",
    ]);
    // A day within a date's span is that date.
    expect(titles({ filters: [{ column: ids.due, op: "is", value: "2026-12-01" }], sorts: [] })).toEqual([
      "Plant tulips",
    ]);
    expect(titles({ filters: [{ column: ids.due, op: "before", value: "2026-11-25" }], sorts: [] })).toEqual(["Water"]);
    // Every filter, and one still without a value lets everything through.
    expect(
      titles({
        filters: [
          { column: ids.estimate, op: "lt", value: 5 },
          { column: "title", op: "contains", value: null },
        ],
        sorts: [],
      }),
    ).toEqual(["Plant tulips", "Prune roses"]);
    // A filter on a column that's gone is ignored.
    expect(titles({ filters: [{ column: "gone", op: "is", value: "x" }], sorts: [] })).toHaveLength(3);
  });

  it("counts dates from today", () => {
    const today = "2026-12-02";
    const relative = (op: Filter["op"], token: string) =>
      applyView(
        data,
        { filters: [{ column: ids.due, op, value: null, relative: token }], sorts: [] },
        columnsOf(data),
        "en",
        today,
      ).map((row) => row.title);
    // Tulips span 30 Nov to 2 Dec, Water is on 20 Nov.
    expect(relative("is", "day:0")).toEqual(["Plant tulips"]);
    expect(relative("is", "day:1")).toEqual([]);
    expect(relative("before", "day:0")).toEqual(["Plant tulips", "Water"]);
    expect(relative("before", "week:0")).toEqual(["Water"]);
    expect(relative("is", "past:12")).toEqual(["Plant tulips", "Water"]);
    expect(relative("after", "past:7")).toEqual([]);
    expect(relative("is", "month:-1")).toEqual(["Plant tulips", "Water"]);
    // One that isn't a relative date lets every row through, as an older app takes it.
    expect(relative("is", "soon")).toHaveLength(3);
    expect(
      cellsFor({ filters: [{ column: ids.due, op: "is", value: null, relative: "day:1" }] }, columnsOf(data), today),
    ).toEqual({ cells: { [ids.due]: { start: "2026-12-03", end: null } } });
    expect(
      cellsFor({ filters: [{ column: ids.due, op: "is", value: null, relative: "week:0" }] }, columnsOf(data), today),
    ).toEqual({ cells: { [ids.due]: { start: today, end: null } } });
  });

  it("colours each row by the first rule it meets", () => {
    const colors = rowColors(
      data,
      data.rows,
      [
        { column: ids.due, op: "before", value: null, relative: "day:0", color: "red" },
        { column: ids.status, op: "is", value: ids.todo, color: "blue" },
        { column: ids.estimate, op: "gt", value: 0, color: "green" },
        // Still without a value: it colours nothing.
        { column: "title", op: "contains", value: null, color: "pink" },
      ],
      columnsOf(data),
      "en",
      "2026-12-02",
    );
    const byTitle = Object.fromEntries(data.rows.map((row) => [row.title, colors.get(row.id)]));
    expect(byTitle).toEqual({ "Plant tulips": "red", "Prune roses": "blue", Water: "red" });
  });

  it("sorts by its sorts, empty values last either way", () => {
    expect(titles({ filters: [], sorts: [{ column: ids.estimate, direction: "desc" }] })).toEqual([
      "Water",
      "Plant tulips",
      "Prune roses",
    ]);
    expect(titles({ filters: [], sorts: [{ column: ids.due, direction: "desc" }] })).toEqual([
      "Plant tulips",
      "Water",
      "Prune roses",
    ]);
    // By the options' order, not their names.
    expect(titles({ filters: [], sorts: [{ column: ids.status, direction: "asc" }] })).toEqual([
      "Prune roses",
      "Plant tulips",
      "Water",
    ]);
    expect(titles({ filters: [], sorts: [{ column: "title", direction: "asc" }] })).toEqual([
      "Plant tulips",
      "Prune roses",
      "Water",
    ]);
  });

  it("starts a new row so that it meets the view's filters", () => {
    expect(
      cellsFor(
        {
          filters: [
            { column: ids.status, op: "is", value: ids.todo },
            { column: ids.done, op: "checked", value: null },
            { column: "title", op: "is", value: "Weed" },
            { column: ids.estimate, op: "gt", value: 3 },
          ],
        },
        columnsOf(data),
      ),
    ).toEqual({ title: "Weed", cells: { [ids.status]: ids.todo, [ids.done]: true } });
  });

  it("keeps views as records of the database, each setting a field of its own", async () => {
    const database = data.database.id;
    const table = await createView(store, SPACE, database, "table", "All");
    const board = await createView(store, SPACE, database, "board", "By status");
    await updateView(store, SPACE, board, { group: ids.status, sorts: [{ column: "title", direction: "asc" }] });
    await updateView(store, SPACE, table, { deleted: true });

    const views = await listViews(store, SPACE, database);
    expect(views.map((view) => [view.name, view.layout, view.group, view.sorts.length])).toEqual([
      ["By status", "board", ids.status, 1],
    ]);
  });

  it("moves views between others", async () => {
    const database = data.database.id;
    const a = await createView(store, SPACE, database, "table", "A");
    const b = await createView(store, SPACE, database, "board", "B");
    const c = await createView(store, SPACE, database, "list", "C");
    const names = async () => (await listViews(store, SPACE, database)).map((view) => view.name);
    await moveView(store, SPACE, database, c, null, a);
    expect(await names()).toEqual(["C", "A", "B"]);
    await moveView(store, SPACE, database, c, b, null);
    expect(await names()).toEqual(["A", "B", "C"]);
    await moveView(store, SPACE, database, a, b, c);
    expect(await names()).toEqual(["B", "A", "C"]);
  });
});

describe("search", () => {
  const found = (query: string) => searchRows(data, data.rows, columnsOf(data), query, "en").map((row) => row.title);

  it("finds rows by every word, in their titles and cells, ignoring case", () => {
    expect(found("")).toEqual(["Plant tulips", "Prune roses", "Water"]);
    expect(found("tulips")).toEqual(["Plant tulips"]);
    expect(found("DOING")).toEqual(["Plant tulips"]);
    expect(found("prune to")).toEqual(["Prune roses"]);
    expect(found("10")).toEqual(["Water"]);
    expect(found("roses doing")).toEqual([]);
  });

  it("doesn't find checkboxes' true and false", () => {
    expect(found("true")).toEqual([]);
  });
});

describe("ad-hoc filters", () => {
  const kept = (quick: QuickFilters) =>
    applyQuick(data, data.rows, columnsOf(data), quick, "en").map((row) => row.title);

  it("takes a kind of filter per type of property", () => {
    const kinds = Object.fromEntries(columnsOf(data).map((column) => [column.key, quickKind(column)]));
    expect(kinds).toEqual({
      title: "text",
      [ids.status]: "options",
      [ids.done]: "flag",
      [ids.due]: "dates",
      [ids.estimate]: "range",
    });
  });

  it("keeps the rows that meet every filter set, and lets empty ones through", () => {
    expect(kept({})).toEqual(["Plant tulips", "Prune roses", "Water"]);
    expect(kept({ title: { kind: "text", text: "  " } })).toEqual(["Plant tulips", "Prune roses", "Water"]);
    expect(kept({ title: { kind: "text", text: "R" } })).toEqual(["Prune roses", "Water"]);
    expect(kept({ [ids.status]: { kind: "options", ids: [ids.todo, ids.doing] } })).toEqual([
      "Plant tulips",
      "Prune roses",
    ]);
    expect(kept({ [ids.done]: { kind: "flag", on: false } })).toEqual(["Plant tulips", "Water"]);
    expect(kept({ [ids.estimate]: { kind: "range", min: 2, max: null } })).toEqual(["Plant tulips", "Water"]);
    expect(kept({ [ids.estimate]: { kind: "range", min: 2, max: 5 } })).toEqual(["Plant tulips"]);
    // A date range overlaps a row's dates.
    expect(kept({ [ids.due]: { kind: "dates", from: "2026-12-01", to: null } })).toEqual(["Plant tulips"]);
    expect(kept({ [ids.due]: { kind: "dates", from: "2026-11-01", to: "2026-11-29" } })).toEqual(["Water"]);
    expect(kept({ title: { kind: "text", text: "a" }, [ids.estimate]: { kind: "range", min: null, max: 5 } })).toEqual([
      "Plant tulips",
    ]);
    expect(quickActive({ kind: "options", ids: [] })).toBe(false);
  });
});

/** The cases the server's filters are tested on too (server/src/CalDav/Filters.php), for calendars. */
describe("filters as the server has them", () => {
  const fixtures = JSON.parse(sharedFilters) as {
    database: string;
    records: { id: string; type: string; fields: Record<string, unknown> }[];
    cases: { filters: Filter[]; rows: string[] }[];
  };

  it.each(fixtures.cases)("filters by $filters.0.column $filters.0.op $filters.0.value", async ({ filters, rows }) => {
    for (const record of fixtures.records) await store.write("shared", record.id, record.type, record.fields);
    const shared = (await loadDatabase(store, "shared", fixtures.database))!;

    const shown = applyView(shared, { filters, sorts: [] }, columnsOf(shared), "en");

    expect(shown.map((row) => row.id)).toEqual(rows);
  });
});
