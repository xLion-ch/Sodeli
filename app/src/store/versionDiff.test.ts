import { describe, expect, it } from "vitest";
import type { EditorBlock } from "./blocks";
import { diffVersions } from "./versionDiff";
import type { Snapshot } from "./versions";

function block(id: string, text: string, children: EditorBlock[] = [], type = "paragraph"): EditorBlock {
  return { id, type, props: {}, content: [{ type: "text", text, styles: {} }], children };
}

function snapshot(blocks: EditorBlock[], title = "Page"): Snapshot {
  return { title, icon: null, cover: null, blocks };
}

describe("diffVersions", () => {
  it("lists the blocks that came, went and changed, in the page's order", () => {
    const before = snapshot([block("a", "Keep"), block("b", "Old text"), block("c", "Gone"), block("d", "Also kept")]);
    const after = snapshot([block("a", "Keep"), block("b", "New text"), block("d", "Also kept", [block("e", "New")])]);

    expect(diffVersions(before, after).blocks).toEqual([
      { id: "b", kind: "changed", type: "paragraph", depth: 0, text: "New text", before: "Old text" },
      { id: "c", kind: "removed", type: "paragraph", depth: 0, text: "Gone" },
      { id: "e", kind: "added", type: "paragraph", depth: 1, text: "New" },
    ]);
  });

  it("notices a change of type or props without one of text", () => {
    const before = snapshot([block("a", "Task", [], "paragraph")]);
    const after = snapshot([{ ...block("a", "Task", [], "checkListItem"), props: { checked: true } }]);

    expect(diffVersions(before, after).blocks).toEqual([
      { id: "a", kind: "changed", type: "checkListItem", depth: 0, text: "Task" },
    ]);
  });

  it("puts a block removed at the start first", () => {
    const diff = diffVersions(snapshot([block("x", "First"), block("a", "A")]), snapshot([block("a", "A")]));
    expect(diff.blocks.map((change) => [change.id, change.kind])).toEqual([["x", "removed"]]);
  });

  it("tells title and icon changes, and when nothing changed", () => {
    const before: Snapshot = { title: "Old", icon: null, cover: "teal", blocks: [block("a", "A")] };
    const after: Snapshot = { title: "New", icon: "🍕", cover: "teal", blocks: [block("a", "A")] };

    const diff = diffVersions(before, after);
    expect(diff.title).toEqual({ before: "Old", after: "New" });
    expect(diff.icon).toEqual({ before: null, after: "🍕" });
    expect(diff.same).toBe(false);
    expect(diffVersions(after, after).same).toBe(true);
  });

  it("tells which of a row's cells changed", () => {
    const before: Snapshot = { ...snapshot([]), cells: { status: "a", done: true } };
    const after: Snapshot = { ...snapshot([]), cells: { status: "b", due: { start: "2026-11-30", end: null } } };

    const diff = diffVersions(before, after);
    expect(diff.cells.sort()).toEqual(["done", "due", "status"]);
    expect(diff.same).toBe(false);
    expect(diffVersions(after, { ...after, cells: { ...after.cells } }).same).toBe(true);
  });

  it("counts every block as new in the first version", () => {
    const diff = diffVersions(null, snapshot([block("a", "A")], ""));
    expect(diff.blocks.map((change) => change.kind)).toEqual(["added"]);
    expect(diff.title).toBeNull();
  });
});
