import { describe, expect, it } from "vitest";
import { derivedFields } from "./derived";
import { inlineImagesIn } from "./inlineImages";

const image = (id: string, width?: number) => ({
  type: "inlineImage",
  props: { url: `sodeli-file:${id}`, name: `${id}.png`, ...(width === undefined ? {} : { width }) },
});

describe("inlineImagesIn", () => {
  it("finds the images in a block's text and in a table's cells, in order", () => {
    expect(inlineImagesIn([{ type: "text", text: "a" }, image("one", 120)])).toEqual([
      { url: "sodeli-file:one", name: "one.png", width: 120 },
    ]);
    const table = {
      type: "tableContent",
      rows: [{ cells: [[image("two")], { type: "tableCell", content: [image("three")] }] }],
    };
    expect(inlineImagesIn(table).map((found) => found.name)).toEqual(["two.png", "three.png"]);
    expect(inlineImagesIn([{ type: "inlineImage", props: { url: "" } }])).toEqual([]);
  });
});

describe("a block's files", () => {
  it("names the files of the images in its text, for the server's file trash", () => {
    const id = "A".repeat(22);
    const fields = { kind: "paragraph", props: {}, content: [image(id)] };
    expect(derivedFields("block", undefined, fields, false).files).toEqual([id]);
  });
});
