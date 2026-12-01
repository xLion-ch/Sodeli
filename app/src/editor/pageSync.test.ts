import { describe, expect, it } from "vitest";
import type { BlockState, EditorBlock, StoredBlock } from "../store/blocks";
import { changedBlocks, sameStructure } from "./pageSync";

function stored(text: string, position = "V", parent: string | null = null): StoredBlock {
  return { parent, position, kind: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }] };
}

function block(id: string, children: EditorBlock[] = []): EditorBlock {
  return { id, type: "paragraph", props: {}, children };
}

describe("pageSync", () => {
  it("finds the blocks that changed, came or went", () => {
    const before: BlockState = new Map([
      ["same", stored("Same")],
      ["edited", stored("Old")],
      ["moved", stored("Moved", "V")],
      ["gone", stored("Gone")],
    ]);
    const after: BlockState = new Map([
      ["same", stored("Same")],
      ["edited", stored("New")],
      ["moved", stored("Moved", "k")],
      ["new", stored("New")],
    ]);

    expect(changedBlocks(before, after).sort()).toEqual(["edited", "gone", "moved", "new"]);
  });

  it("compares documents by their blocks' ids, nesting and order", () => {
    const document = [block("a", [block("a1")]), block("b")];

    expect(sameStructure(document, [block("a", [block("a1")]), block("b")])).toBe(true);
    expect(sameStructure(document, [block("b"), block("a", [block("a1")])])).toBe(false);
    expect(sameStructure(document, [block("a"), block("a1"), block("b")])).toBe(false);
    expect(sameStructure(document, [block("a", [block("a1")])])).toBe(false);
  });
});
