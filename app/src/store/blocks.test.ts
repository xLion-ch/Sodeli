import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  type BlockState,
  diff,
  type EditorBlock,
  linksIn,
  linksOf,
  loadBlocks,
  saveDocument,
  toDocument,
} from "./blocks";
import { createDatabase } from "./databases";
import { deleteDatabase } from "./db";
import { LocalStore } from "./store";

const NAME = "sodeli-blocks-test";
let store: LocalStore | undefined;

afterEach(async () => {
  store?.close();
  store = undefined;
  await deleteDatabase(NAME);
});

function block(id: string, text: string, children: EditorBlock[] = [], type = "paragraph"): EditorBlock {
  return { id, type, props: {}, content: [{ type: "text", text, styles: {} }], children };
}

/** The document as ids, children in brackets. */
function shape(blocks: EditorBlock[]): unknown[] {
  return blocks.map((block) => (block.children.length ? [block.id, shape(block.children)] : block.id));
}

describe("blocks", () => {
  it("saves a document and loads it back the same", async () => {
    store = await LocalStore.openNamed(NAME);
    const document = [
      block("h", "Title", [], "heading"),
      block("a", "One", [block("a1", "Nested"), block("a2", "Nested too")]),
      { id: "d", type: "divider", props: {}, children: [] },
      { ...block("c", "Done", [], "checkListItem"), props: { checked: true } },
    ];

    await saveDocument(store, "space", "page", new Map(), document);

    expect(toDocument(await loadBlocks(store, "space", "page"))).toEqual(document);
  });

  it("moves an inline database into the trash with its block, and back with it, if it's the page's own", async () => {
    store = await LocalStore.openNamed(NAME);
    const own = await createDatabase(store, "space", "page");
    const other = await createDatabase(store, "space", null);
    const inline = (id: string, database: string): EditorBlock => ({
      id,
      type: "database",
      props: { database },
      children: [],
    });
    const deleted = async (id: string) => (await store!.get("space", id))?.fields.deleted === true;

    let state = await saveDocument(store, "space", "page", new Map(), [inline("a", own), inline("b", other)]);
    state = await saveDocument(store, "space", "page", state, [block("p", "Gone")]);
    expect([await deleted(own), await deleted(other)]).toEqual([true, false]);

    await saveDocument(store, "space", "page", state, [inline("a", own)]);
    expect(await deleted(own)).toBe(false);
  });

  it("writes only what changed: typing changes one block's content", () => {
    const { after: before } = diff("page", new Map(), [block("a", "One"), block("b", "Two")]);

    const { writes } = diff("page", before, [block("a", "One!"), block("b", "Two")]);

    expect(writes).toEqual([
      { record: "a", set: { content: [{ type: "text", text: "One!", styles: {} }], links: [] } },
    ]);
  });

  it("moves a block by changing its own position, and no other's", () => {
    const { after: before } = diff("page", new Map(), [block("a", "A"), block("b", "B"), block("c", "C")]);

    const { writes, after } = diff("page", before, [block("c", "C"), block("a", "A"), block("b", "B")]);

    expect(writes.map((write) => [write.record, Object.keys(write.set)])).toEqual([["c", ["position"]]]);
    expect(shape(toDocument(after))).toEqual(["c", "a", "b"]);
  });

  it("nests and un-nests by changing the parent", () => {
    const { after: before } = diff("page", new Map(), [block("a", "A"), block("b", "B")]);

    const nested = diff("page", before, [block("a", "A", [block("b", "B")])]);
    expect(nested.writes.map((write) => write.set.parent)).toEqual(["a"]);
    expect(shape(toDocument(nested.after))).toEqual([["a", ["b"]]]);

    const back = diff("page", nested.after, [block("a", "A"), block("b", "B")]);
    expect(shape(toDocument(back.after))).toEqual(["a", "b"]);
  });

  it("inserts between blocks without touching them, and deletes what's gone", () => {
    const { after: before } = diff("page", new Map(), [block("a", "A"), block("b", "B")]);

    const { writes, after } = diff("page", before, [block("a", "A"), block("new", "New")]);

    expect(writes.map((write) => write.record)).toEqual(["new", "b"]);
    expect(writes[1]!.set).toEqual({ deleted: true });
    expect(shape(toDocument(after))).toEqual(["a", "new"]);
  });

  it("keeps the pages a block links to beside its content", () => {
    const link = (page: string) => ({ type: "pageLink", props: { page } });
    const content = [{ type: "text", text: "See ", styles: {} }, link("p1"), link("p2"), link("p1")];
    expect(linksIn(content)).toEqual(["p1", "p2"]);
    expect(linksIn(null)).toEqual([]);

    const { writes } = diff("page", new Map(), [{ ...block("a", ""), content }]);
    expect(writes[0]!.set.links).toEqual(["p1", "p2"]);
  });

  it("keeps a task's reminder as its due date and its box change", () => {
    const task = (checked: boolean, date: string | null): EditorBlock => ({
      id: "t",
      type: "checkListItem",
      props: { checked },
      content: [{ type: "text", text: "Milk ", styles: {} }, ...(date ? [{ type: "dueDate", props: { date } }] : [])],
      children: [],
    });
    const nine = new Date(2026, 11, 5, 9).getTime();
    const first = diff("page", new Map(), [task(false, "2026-12-05")]);
    expect(first.writes[0]!.set.remindAt).toBe(nine);
    const checked = diff("page", first.after, [task(true, "2026-12-05")]);
    expect(checked.writes[0]!.set).toEqual({ props: { checked: true }, remindAt: null });
    const moved = diff("page", first.after, [task(false, "2026-12-06")]);
    expect(moved.writes[0]!.set.remindAt).toBe(new Date(2026, 11, 6, 9).getTime());
    const without = diff("page", new Map(), [task(false, null)]);
    expect(without.writes[0]!.set).not.toHaveProperty("remindAt");
  });

  it("keeps the page a link-to-page block links to, as its props change", () => {
    const linkTo = (page: string): EditorBlock => ({
      id: "l",
      type: "linkToPage",
      props: { page },
      content: undefined,
      children: [],
    });
    expect(linksOf({ kind: "linkToPage", props: { page: "p1" }, content: null })).toEqual(["p1"]);
    expect(linksOf({ kind: "linkToPage", props: { page: "" }, content: null })).toEqual([]);
    const first = diff("page", new Map(), [linkTo("p1")]);
    expect(first.writes[0]!.set.links).toEqual(["p1"]);
    const second = diff("page", first.after, [linkTo("p2")]);
    expect(second.writes[0]!.set).toEqual({ props: { page: "p2" }, links: ["p2"] });
    // A paragraph's props alone leave its links be.
    const paragraph = diff("page", new Map(), [block("a", "text")]);
    const coloured = diff("page", paragraph.after, [{ ...block("a", "text"), props: { textColor: "red" } }]);
    expect(coloured.writes[0]!.set).toEqual({ props: { textColor: "red" } });
  });

  it("puts a block whose parent is gone at the top", () => {
    const state: BlockState = new Map([
      ["child", { parent: "missing", position: "V", kind: "paragraph", props: {}, content: null }],
    ]);
    expect(shape(toDocument(state))).toEqual(["child"]);
  });

  it("merges edits of two devices to different blocks of one page", async () => {
    const a = await LocalStore.openNamed(`${NAME}-a`);
    const b = await LocalStore.openNamed(`${NAME}-b`);
    try {
      const start = [block("x", "X"), block("y", "Y")];
      const fromA = await a.writeMany(
        "space",
        diff("page", new Map(), start).writes.map((write) => ({ ...write, type: "block" })),
      );
      await b.applyPulled("space", fromA, 1);

      const stateA = await loadBlocks(a, "space", "page");
      const stateB = await loadBlocks(b, "space", "page");
      const editA = await a.writeMany(
        "space",
        diff("page", stateA, [block("x", "X by A"), block("y", "Y")]).writes.map((w) => ({ ...w, type: "block" })),
      );
      const editB = await b.writeMany(
        "space",
        diff("page", stateB, [block("x", "X"), block("y", "Y by B")]).writes.map((w) => ({ ...w, type: "block" })),
      );
      await a.applyPulled("space", editB, 2);
      await b.applyPulled("space", editA, 2);

      const expected = [block("x", "X by A"), block("y", "Y by B")];
      expect(toDocument(await loadBlocks(a, "space", "page"))).toEqual(expected);
      expect(toDocument(await loadBlocks(b, "space", "page"))).toEqual(expected);
    } finally {
      a.close();
      b.close();
      await deleteDatabase(`${NAME}-a`);
      await deleteDatabase(`${NAME}-b`);
    }
  });
});
