import { BlockNoteEditor } from "@blocknote/core";
import { describe, expect, it } from "vitest";
import { DICTIONARY } from "./look";
import { schema } from "./schema";
import { filterItems, slashMenuItems } from "./slashMenu";

const editor = BlockNoteEditor.create({ schema, dictionary: DICTIONARY });

describe("slashMenuItems", () => {
  it("offers the file blocks the server names, and no others", () => {
    const titles = (blocks: Parameters<typeof slashMenuItems>[1]) =>
      slashMenuItems(editor, blocks)
        .map((item) => item.title)
        .filter((title) => ["Image", "Video", "Audio", "File"].includes(title));

    expect(titles(["image", "video", "audio", "file"])).toEqual(["Image", "Video", "Audio", "File"]);
    expect(titles(["image", "file"])).toEqual(["Image", "File"]);
    expect(titles([])).toEqual([]);
  });

  it("finds BlockNote's blocks and the app's own by their names in every language", () => {
    const items = slashMenuItems(editor, ["image"], () => Promise.resolve("db"));
    const found = (query: string) => filterItems(items, query).map((item) => item.title);

    expect(found("überschrift")).toContain("Heading 1");
    expect(found("titre")).toContain("Heading 1");
    expect(found("seite")).toContain("Link to page");
    expect(found("pagina")).toContain("Inline link to page");
    expect(found("bild")).toEqual(["Image", "Inline image"]);
    expect(found("datenbank")).toEqual(["Database"]);
    expect(found("tabelle")).toContain("Table");
    expect(found("page")).toContain("Link to page");
    expect(found("seitenumbruch")).toEqual(["Page Break"]);
    expect(found("saut")).toEqual(["Page Break"]);
  });
});
