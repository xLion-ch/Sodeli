import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cellText, columnsOf, valueOf } from "../database/columns";
import {
  addProperty,
  addRow,
  cellField,
  createDatabase,
  loadDatabase,
  moveColumn,
  moveOption,
  newOption,
  readCell,
  setCell,
  setRelated,
  TITLE,
  updateCell,
  updateProperty,
} from "./databases";
import { deleteDatabase } from "./db";
import { apply } from "./merge";
import { createPage, listPages, movePage, pageTree, withoutRows } from "./pages";
import { LocalStore } from "./store";

const NAME = "sodeli-databases-test";
const SPACE = "space";
let store: LocalStore;

beforeEach(async () => {
  store = await LocalStore.openNamed(NAME);
});

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

async function load(id: string) {
  const data = await loadDatabase(store, SPACE, id);
  if (!data) throw new Error("not a database");
  return data;
}

describe("databases", () => {
  it("keeps rows out of the sidebar's tree, but not out of the pages", async () => {
    const database = await createDatabase(store, SPACE, null);
    const row = await addRow(store, SPACE, database);
    const page = await createPage(store, SPACE, null);

    const pages = await listPages(store, SPACE);
    expect(
      pageTree(pages)
        .find((node) => node.id === database)
        ?.children.map((child) => child.id),
    ).toEqual([row]);
    expect(withoutRows(pageTree(pages)).map((node) => [node.id, node.children.length])).toEqual([
      [database, 0],
      [page, 0],
    ]);
    // Nothing moves into a database from the tree.
    await movePage(store, SPACE, page, database, null, null);
    expect((await listPages(store, SPACE)).find((candidate) => candidate.id === page)?.parent).toBeNull();
  });

  it("reads each cell as its property's type says, and anything else as empty", async () => {
    const database = await createDatabase(store, SPACE, null);
    const done = await addProperty(store, SPACE, database, "Done", "checkbox");
    const row = await addRow(store, SPACE, database, { [done]: true });

    let data = await load(database);
    const column = columnsOf(data).find((candidate) => candidate.key === done)!;
    expect(valueOf(data, data.rows[0]!, column)).toBe(true);

    // A number now: the stored value reads as none, and comes back with the type.
    await updateProperty(store, SPACE, done, { type: "number" });
    data = await load(database);
    expect(valueOf(data, data.rows[0]!, columnsOf(data)[1]!)).toBeNull();
    await updateProperty(store, SPACE, done, { type: "checkbox" });
    data = await load(database);
    expect(valueOf(data, data.rows[0]!, columnsOf(data)[1]!)).toBe(true);
    expect(data.rows[0]!.id).toBe(row);

    expect(readCell("date", { start: "2026-11-30", end: "nope" })).toEqual({ start: "2026-11-30", end: null });
    expect(readCell("date", { start: "30.11.2026" })).toBeNull();
    expect(readCell("date", { start: "2026-11-30T14:30+01:00", end: null })).toEqual({
      start: "2026-11-30T14:30+01:00",
      end: null,
    });
    expect(readCell("number", Number.NaN)).toBeNull();
    expect(readCell("multiSelect", "x")).toEqual([]);
  });

  it("keeps a select's options that exist only", async () => {
    const database = await createDatabase(store, SPACE, null);
    const status = await addProperty(store, SPACE, database, "Status", "select");
    const todo = newOption("To do", []);
    const done = newOption("Done", [todo]);
    await updateProperty(store, SPACE, status, { options: [todo, done] });
    expect(todo.color).not.toBe(done.color);
    await addRow(store, SPACE, database, { [status]: done.id });

    let data = await load(database);
    const column = columnsOf(data)[1]!;
    expect(cellText(data, column, valueOf(data, data.rows[0]!, column), "en")).toBe("Done");

    await updateProperty(store, SPACE, status, { options: [todo] });
    data = await load(database);
    expect(valueOf(data, data.rows[0]!, columnsOf(data)[1]!)).toBeNull();
  });

  it("merges edits to different cells of a row, and to different properties", async () => {
    const database = await createDatabase(store, SPACE, null);
    const a = await addProperty(store, SPACE, database, "A", "text");
    const b = await addProperty(store, SPACE, database, "B", "text");
    const row = await addRow(store, SPACE, database);
    const record = await store.get(SPACE, row);
    const mine = { id: "1", space: SPACE, record: row, type: "page", set: { [cellField(a)]: "mine" }, hlc: "z1" };
    const theirs = { id: "2", space: SPACE, record: row, type: "page", set: { [cellField(b)]: "theirs" }, hlc: "z2" };
    const merged = apply(apply(record, theirs)!, mine)!;
    expect([merged.fields[cellField(a)], merged.fields[cellField(b)]]).toEqual(["mine", "theirs"]);
  });

  it("orders properties, and moves them", async () => {
    const database = await createDatabase(store, SPACE, null);
    const a = await addProperty(store, SPACE, database, "A", "text");
    const b = await addProperty(store, SPACE, database, "B", "number");
    const c = await addProperty(store, SPACE, database, "C", "url");
    await moveColumn(store, SPACE, database, c, null, a);
    await updateProperty(store, SPACE, b, { deleted: true });

    const data = await load(database);
    expect(data.properties.map((property) => property.name)).toEqual(["C", "A"]);
  });

  it("moves the rows' titles among the properties, and properties beside them", async () => {
    const database = await createDatabase(store, SPACE, null);
    const a = await addProperty(store, SPACE, database, "A", "text");
    const b = await addProperty(store, SPACE, database, "B", "number");
    const names = async () =>
      columnsOf(await load(database)).map((column) => (column.kind === "property" ? column.property.name : column.key));
    expect(await names()).toEqual(["title", "A", "B"]);

    await moveColumn(store, SPACE, database, TITLE, a, b);
    expect(await names()).toEqual(["A", "title", "B"]);
    await moveColumn(store, SPACE, database, TITLE, b, null);
    expect(await names()).toEqual(["A", "B", "title"]);
    await moveColumn(store, SPACE, database, a, b, TITLE);
    expect(await names()).toEqual(["B", "A", "title"]);
    await moveColumn(store, SPACE, database, TITLE, null, b);
    await moveColumn(store, SPACE, database, a, TITLE, b);
    expect(await names()).toEqual(["title", "A", "B"]);
  });

  it("gives the rows' titles a place of their own once a property goes right after them", async () => {
    const database = await createDatabase(store, SPACE, null);
    const a = await addProperty(store, SPACE, database, "A", "text");
    const b = await addProperty(store, SPACE, database, "B", "number");
    await moveColumn(store, SPACE, database, b, TITLE, a);
    expect(columnsOf(await load(database)).map((column) => column.key)).toEqual([TITLE, b, a]);
  });

  it("shows a relation in reverse in its target, and links rows from either side", async () => {
    const projects = await createDatabase(store, SPACE, null);
    const people = await createDatabase(store, SPACE, null);
    const owners = await addProperty(store, SPACE, projects, "Owners", "relation");
    await updateProperty(store, SPACE, owners, { target: people, reverse: "Projects" });
    const garden = await addRow(store, SPACE, projects);
    await store.write(SPACE, garden, "page", { title: "Garden" });
    const anna = await addRow(store, SPACE, people);
    await store.write(SPACE, anna, "page", { title: "Anna" });
    const ben = await addRow(store, SPACE, people);
    await store.write(SPACE, ben, "page", { title: "Ben" });

    const relation = (await load(projects)).properties[0]!;
    await setRelated(store, SPACE, relation, garden, anna, true);
    // From the other side: Ben's "Projects" gets the garden, stored in the garden's cell.
    await setRelated(store, SPACE, relation, garden, ben, true);

    const projectData = await load(projects);
    const ownersColumn = columnsOf(projectData)[1]!;
    expect(cellText(projectData, ownersColumn, valueOf(projectData, projectData.rows[0]!, ownersColumn), "en")).toBe(
      "Anna, Ben",
    );
    const peopleData = await load(people);
    const reverse = columnsOf(peopleData).at(-1)!;
    expect(reverse.kind).toBe("reverse");
    expect(
      peopleData.rows.map((row) => cellText(peopleData, reverse, valueOf(peopleData, row, reverse), "en")),
    ).toEqual(["Garden", "Garden"]);

    await setRelated(store, SPACE, relation, garden, anna, false);
    await updateProperty(store, SPACE, owners, { reverse: null });
    const after = await load(people);
    expect(columnsOf(after).map((column) => column.kind)).toEqual(["title"]);
    expect(await store.get(SPACE, garden).then((record) => record?.fields[cellField(owners)])).toEqual([ben]);
  });

  it("adds rows with their cells, between others", async () => {
    const database = await createDatabase(store, SPACE, null);
    const done = await addProperty(store, SPACE, database, "Done", "checkbox");
    const first = await addRow(store, SPACE, database);
    const last = await addRow(store, SPACE, database);
    const middle = await addRow(store, SPACE, database, { [done]: true }, { before: first, after: last });
    await setCell(store, SPACE, first, done, false);

    const data = await load(database);
    expect(data.rows.map((row) => row.id)).toEqual([first, middle, last]);
    expect(data.rows.map((row) => row.cells[done] ?? null)).toEqual([false, true, null]);
  });
});

describe("updateCell", () => {
  it("builds each change on the one before, made before it was written", async () => {
    const database = await createDatabase(store, SPACE, null);
    const when = await addProperty(store, SPACE, database, "When", "date");
    const row = await addRow(store, SPACE, database);
    await setCell(store, SPACE, row, when, { start: "2026-12-15", end: "2026-12-15" });

    // As two times typed one after the other: neither waits for the other.
    const start = updateCell(store, SPACE, row, when, "date", (current) => ({
      ...(current as { start: string; end: string | null }),
      start: "2026-12-14",
    }));
    const end = updateCell(store, SPACE, row, when, "date", (current) => ({
      ...(current as { start: string; end: string | null }),
      end: "2026-12-16",
    }));
    await Promise.all([start, end]);

    expect((await load(database)).rows[0]!.cells[when]).toEqual({ start: "2026-12-14", end: "2026-12-16" });
  });
});

describe("moveOption", () => {
  const options = ["a", "b", "c"].map((id) => ({ id, name: id, color: "gray" as const }));
  const ids = (list: { id: string }[]) => list.map((option) => option.id);

  it("puts an option after another, or first", () => {
    expect(ids(moveOption(options, "a", "c"))).toEqual(["b", "c", "a"]);
    expect(ids(moveOption(options, "c", "a"))).toEqual(["a", "c", "b"]);
    expect(ids(moveOption(options, "b", null))).toEqual(["b", "a", "c"]);
  });

  it("leaves the options as they are for an option they don't have", () => {
    expect(moveOption(options, "x", "a")).toBe(options);
  });
});
