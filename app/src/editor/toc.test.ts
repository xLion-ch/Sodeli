import { describe, expect, it } from "vitest";
import { headingNumbers, headingsOf, TOC_MAX_DEPTH, tocSettings } from "./toc";

const heading = (id: string, level: number, text = id) => ({
  id,
  type: "heading",
  props: { level },
  content: [{ type: "text", text, styles: {} }],
  children: [],
});

describe("headingsOf", () => {
  it("lists as many layers as asked, counted from the page's shallowest heading", () => {
    const blocks = [heading("a", 2), heading("b", 3), heading("c", 4), heading("d", 5)];
    expect(headingsOf(blocks).map((found) => [found.id, found.depth])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
    ]);
    expect(headingsOf(blocks, 1).map((found) => found.id)).toEqual(["a"]);
    expect(headingsOf(blocks, TOC_MAX_DEPTH).map((found) => found.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("headingNumbers", () => {
  it("numbers headings by their depth, a 0 for a level skipped", () => {
    const blocks = [heading("a", 1), heading("b", 2), heading("c", 2), heading("d", 1), heading("e", 3)];
    const numbers = headingNumbers(headingsOf(blocks, TOC_MAX_DEPTH));
    expect([...numbers.values()]).toEqual(["1", "1.1", "1.2", "2", "2.0.1"]);
  });
});

describe("tocSettings", () => {
  it("takes the defaults for props missing or not valid", () => {
    expect(tocSettings({})).toEqual({
      depth: 3,
      numbered: false,
      title: "",
      pdfPageNumbers: true,
      pdfLeaders: true,
      pdfLinks: true,
      pdfSubpages: true,
    });
    expect(tocSettings({ depth: 9, numbered: "yes", title: 4 }).depth).toBe(3);
    expect(tocSettings({ depth: 2, numbered: true, pdfLinks: false })).toMatchObject({
      depth: 2,
      numbered: true,
      pdfLinks: false,
    });
  });
});
