import { describe, expect, it } from "vitest";
import { schema } from "../editor/schema";
import type { EditorBlock } from "../store/blocks";
import {
  clean,
  contentSize,
  DEFAULT_LAYOUT,
  pdfDocument,
  type PdfNode,
  type PdfOptions,
  readLayout,
  scaled,
} from "./pdf";
import { renderPdf } from "./pdfRender";
import { dataUrl, opaquePng } from "./png";

function text(value: string, styles: Record<string, unknown> = {}) {
  return { type: "text", text: value, styles };
}

function block(
  id: string,
  type: string,
  content: unknown[] = [],
  props: Record<string, unknown> = {},
  children: EditorBlock[] = [],
): EditorBlock {
  return { id, type, props, content, children };
}

// A 1 × 1 opaque PNG, as pdfExport.ts makes them.
const PIXEL = dataUrl("image/png", await opaquePng(1, 1, new Uint8Array([200, 100, 50, 255])));

function options(blocks: EditorBlock[], extra: Partial<PdfOptions> = {}): PdfOptions {
  return {
    pages: [
      { id: "p1", snapshot: { title: "First 🎉", icon: "📒", cover: "sodeli-file:cover", blocks } },
      {
        id: "p2",
        snapshot: { title: "", icon: null, cover: null, blocks: [] },
        table: { columns: ["Name", "Done"], rows: [{ page: "p1", title: "First", cells: ["✓"] }] },
        properties: [["Status", "Open"]],
      },
    ],
    titleOf: (page) => ({ p1: "First", p2: "Second", db: "Tasks" })[page] ?? "Elsewhere",
    tables: new Map([["db", { columns: ["Name"], rows: [{ page: "r1", title: "Row", cells: [] }] }]]),
    assets: {
      image: (url) =>
        url === "sodeli-file:cover" || url === "sodeli-file:img" ? { data: PIXEL, width: 1, height: 1 } : undefined,
      icon: () => ({ data: PIXEL, width: 1, height: 1 }),
    },
    untitled: "Untitled",
    title: "First",
    ...extra,
  };
}

/** Every node of the definition, depth first. */
function nodes(node: unknown): Record<string, unknown>[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (typeof node !== "object" || node === null) return [];
  const record = node as Record<string, unknown>;
  return [record, ...Object.values(record).flatMap(nodes)];
}

describe("pdfDocument", () => {
  const blocks = [
    block("toc", "toc"),
    block("h1", "heading", [text("Intro")], { level: 1 }),
    block("par", "paragraph", [
      text("Bold", { bold: true }),
      text(" and "),
      { type: "link", href: "https://example.com", content: [text("a link")] },
      { type: "link", href: "javascript:alert(1)", content: [text("not a link")] },
      { type: "pageLink", props: { page: "p2" } },
      { type: "pageLink", props: { page: "p9" } },
    ]),
    block("h2", "heading", [text("Details")], { level: 2 }),
    block("deep", "heading", [text("Too deep")], { level: 4 }),
  ];

  it("starts each page on a sheet of its own, with its title as a bookmark", () => {
    const definition = pdfDocument(options(blocks));
    const content = definition.content as Record<string, unknown>[];
    expect(content).toHaveLength(2);
    expect(content[0]!.pageBreak).toBeUndefined();
    expect(content[1]!.pageBreak).toBe("before");
    const titles = nodes(content).filter((node) => typeof node.id === "string" && node.id.startsWith("page-"));
    expect(titles.map((node) => [node.id, node.text, node.outline])).toEqual([
      ["page-p1", "First", true],
      ["page-p2", "Untitled", true],
    ]);
  });

  it("links a table of contents to the headings, and pages only when they're in the PDF", () => {
    const all = nodes(pdfDocument(options(blocks)).content as PdfNode);
    const destinations = all
      .filter((node) => "linkToDestination" in node)
      .map((node) => [node.text, node.linkToDestination]);
    expect(destinations).toEqual(
      expect.arrayContaining([
        ["Intro", "heading-h1"],
        ["Details", "heading-h2"],
        ["Second", "page-p2"],
        ["First", "page-p1"],
      ]),
    );
    expect(destinations.some(([text]) => text === "Too deep")).toBe(false);
    expect(all.find((node) => node.text === "Elsewhere")).not.toHaveProperty("linkToDestination");
    expect(all.find((node) => node.text === "a link")).toHaveProperty("link", "https://example.com");
    expect(all.find((node) => node.text === "not a link")).not.toHaveProperty("link");
  });

  it("lays out a table of contents as its settings say: page numbers with dots, links, subpages, numbers", () => {
    const sub = { id: "p2", parent: "p1", snapshot: { title: "Below", icon: null, cover: null, blocks: [] } };
    const toc = (props: Record<string, unknown>, numberHeadings?: true) =>
      nodes(
        pdfDocument(
          options([], {
            pages: [
              {
                id: "p1",
                snapshot: {
                  title: "First",
                  icon: null,
                  cover: null,
                  ...(numberHeadings ? { numberHeadings } : {}),
                  blocks: [block("toc", "toc", [], props), ...blocks.slice(1)],
                },
              },
              sub,
            ],
          }),
        ).content as PdfNode,
      );

    const all = toc({});
    expect(all.filter((node) => typeof node.pageReference === "string").map((node) => node.pageReference)).toEqual([
      "heading-h1",
      "heading-h2",
      "page-p2",
    ]);
    expect(all.some((node) => (node.dash as unknown) !== undefined)).toBe(true);
    expect(all.find((node) => node.text === "Below")).toHaveProperty("linkToDestination", "page-p2");

    const plain = toc({ pdfPageNumbers: false, pdfLinks: false, pdfSubpages: false, numbered: true, title: "Index" });
    expect(plain.some((node) => "pageReference" in node || "dash" in node)).toBe(false);
    expect(plain.find((node) => node.text === "1  Intro")).not.toHaveProperty("linkToDestination");
    expect(plain.some((node) => node.text === "1.1  Details")).toBe(true);
    expect(plain.some((node) => node.text === "Index")).toBe(true);
    // Its title only, not an entry for it.
    expect(plain.filter((node) => node.text === "Below").map((node) => node.id)).toEqual(["page-p2"]);

    const numbered = toc({ depth: 1 }, true);
    expect(numbered.some((node) => node.text === "1  Intro")).toBe(true);
    expect(numbered.some((node) => node.text === "1.1  Details")).toBe(false);
    expect(numbered.find((node) => node.id === "heading-h2")).toHaveProperty("outlineText", "1.1 Details");
  });

  it("puts the images in a block's text below it, as wide as they're shown", () => {
    const all = nodes(
      pdfDocument(
        options([
          block("p", "paragraph", [
            text("Look "),
            { type: "inlineImage", props: { url: "sodeli-file:img", name: "a.png", width: 40 } },
          ]),
        ]),
      ).content as PdfNode,
    );
    const pictures = all.filter((node) => node.image === PIXEL && node.width !== 32);
    expect(pictures).toHaveLength(1);
    expect(all.some((node) => node.text === "Look ")).toBe(true);
  });

  it("renders every block the editor has", async () => {
    const every = Object.entries(schema.blockSchema).map(([type, config]) => {
      const props = Object.fromEntries(
        Object.entries(config.propSchema).map(([name, prop]) => [name, (prop as { default?: unknown }).default]),
      );
      const content =
        config.content === "none"
          ? undefined
          : config.content === "table"
            ? [] // Its content is a table's: its own test has one.
            : [text(`A ${type} ✓ → ü`)];
      if (["image", "video", "audio", "file"].includes(type))
        Object.assign(props, { url: "sodeli-file:img", name: "a.png", caption: "Seen" });
      if (type === "database") props.database = "db";
      return block(`b-${type}`, type, content, props, [block(`c-${type}`, "paragraph", [text("Under it")])]);
    });
    const data = await renderPdf(
      pdfDocument(options([...blocks, ...every, block("n1", "numberedListItem", [text("One")])])),
    );
    expect(new TextDecoder().decode(data.slice(0, 5))).toBe("%PDF-");
  });
});

describe("a PDF's layout", () => {
  const blocks = [
    block("par", "paragraph", [text("Text")]),
    block("img", "image", [], { url: "sodeli-file:img", previewWidth: 4000 }),
    block("div", "divider"),
  ];

  it("takes its paper, orientation and margins", () => {
    const definition = pdfDocument(
      options(blocks, { layout: { ...DEFAULT_LAYOUT, paper: "LETTER", orientation: "landscape", margins: "narrow" } }),
    );
    expect(definition).toMatchObject({
      pageSize: "LETTER",
      pageOrientation: "landscape",
      pageMargins: [36, 36, 36, 36],
    });
    expect(contentSize({ ...DEFAULT_LAYOUT, paper: "LETTER", orientation: "landscape", margins: "narrow" })).toEqual({
      width: 720,
      height: 540,
    });
  });

  it("zooms its content, which still fits within the margins", () => {
    const layout = { ...DEFAULT_LAYOUT, scale: 2 };
    const all = nodes(pdfDocument(options(blocks, { layout })).content);
    const { width } = contentSize(layout);
    const title = all.find((node) => node.id === "page-p1")!;
    expect(title.fontSize).toBe(48);
    expect(title.margin).toEqual([0, 0, 0, 24]);
    const line = all.find((node) => node.type === "line")!;
    expect(line.x2).toBeCloseTo(width);
    const image = all.find((node) => node.image === PIXEL && node.width !== 64)!;
    expect(image.width as number).toBeLessThanOrEqual(width);
    expect((pdfDocument(options(blocks, { layout })).defaultStyle as { fontSize: number }).fontSize).toBe(21);
  });

  it("scales a table's paddings and lines, and leaves its colours", () => {
    const node = scaled({ layout: { paddingLeft: () => 8, fillColor: () => "#fff" }, margin: [1, 2, 3, 4] }, 1.5);
    expect(node.layout.paddingLeft()).toBe(12);
    expect(node.layout.fillColor()).toBe("#fff");
    expect(node.margin).toEqual([1.5, 3, 4.5, 6]);
  });

  it("leaves out page numbers and icons, and lets pages follow on, as chosen", () => {
    const definition = pdfDocument(
      options(blocks, { layout: { ...DEFAULT_LAYOUT, pageNumbers: false, icons: false, newSheet: false } }),
    );
    expect(definition.footer).toBeUndefined();
    expect(nodes(definition.content).some((node) => node.image === PIXEL && node.width === 32)).toBe(false);
    const content = definition.content as Record<string, unknown>[];
    expect(content[1]!.pageBreak).toBeUndefined();
    expect(content[1]!.margin).toEqual([0, 28, 0, 0]);
  });

  it("reads a stored layout, the default's for what isn't one", () => {
    expect(readLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(readLayout({ paper: "A3", orientation: "landscape", margins: "huge", scale: 9, icons: false })).toEqual({
      ...DEFAULT_LAYOUT,
      paper: "A3",
      orientation: "landscape",
      scale: 2,
      icons: false,
    });
  });

  it.each([
    ["A5 landscape at twice the size", { paper: "A5", orientation: "landscape", margins: "wide", scale: 2 }],
    ["A3 at half the size", { paper: "A3", scale: 0.5 }],
  ] as const)("renders %s", async (_, layout) => {
    const tall = { data: PIXEL, width: 400, height: 4000 };
    const data = await renderPdf(
      pdfDocument(
        options(blocks, {
          layout: { ...DEFAULT_LAYOUT, ...layout },
          assets: { ...options([]).assets, image: () => tall },
        }),
      ),
    );
    expect(new TextDecoder().decode(data.slice(0, 5))).toBe("%PDF-");
  });
});

describe("a formula block", () => {
  it("is its picture where there is one, else its LaTeX", () => {
    const formula = block("m", "math", undefined, { latex: "x^2" });
    const drawn = nodes(
      pdfDocument(
        options([formula], { assets: { ...options([]).assets, math: () => ({ data: PIXEL, width: 30, height: 15 }) } }),
      ),
    );
    expect(drawn.some((node) => node.image === PIXEL && node.alignment === "center")).toBe(true);
    const plain = nodes(pdfDocument(options([formula])));
    expect(plain.some((node) => node.text === "x^2" && node.font === "Courier")).toBe(true);
  });
});

describe("a page break", () => {
  it("starts what follows it on a new sheet, and is left out with nothing after it", () => {
    const content = pdfDocument(
      options([
        block("a", "paragraph", [text("Before")]),
        block("break", "pageBreak", undefined),
        block("b", "paragraph", [text("After")]),
        block("end", "pageBreak", undefined),
      ]),
    ).content as PdfNode;
    const broken = nodes(content).filter((node) => node.pageBreak === "before");
    // The second page's own, and the one after the break.
    expect(broken).toHaveLength(2);
    expect(nodes(broken[0]).some((node) => node.text?.toString() === "After")).toBe(true);
    expect(nodes(content).some((node) => node.pageBreak === "after")).toBe(false);
  });
});

describe("a table block", () => {
  it("is a table of its cells, its header rows bold, with as many columns as its widest row", async () => {
    const tableBlock: EditorBlock = {
      id: "t",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        columnWidths: [undefined, undefined],
        headerRows: 1,
        rows: [
          { cells: [[text("Name")], [text("Qty")]] },
          { cells: [{ type: "tableCell", props: {}, content: [text("Apples", { bold: true })] }] },
        ],
      },
      children: [],
    };
    const definition = pdfDocument(options([tableBlock]));
    const found = nodes(definition).find(
      (node) => (node.table as { widths?: unknown } | undefined)?.widths?.toString() === "*,*",
    );
    const body = (found?.table as { body: Record<string, unknown>[][] }).body;
    expect(body.map((row) => row.length)).toEqual([2, 2]);
    expect(body[0]![0]).toMatchObject({ bold: true, fillColor: "#f1f3f5" });
    expect(nodes(body[1]![0]).some((node) => node.text === "Apples" && node.bold === true)).toBe(true);
    expect(body[1]![1]!.text).toBe(" ");
    expect(new TextDecoder().decode((await renderPdf(definition)).slice(0, 5))).toBe("%PDF-");
  });
});

describe("clean", () => {
  it("leaves out emoji, which the PDF's fonts can't show, and keeps the rest", () => {
    expect(clean("Hi 👋🏽 there 👨‍👩‍👧 ❤️ 🇨🇭!")).toBe("Hi  there   !");
    expect(clean("© ™ → ü ✓ 1 #")).toBe("© ™ → ü ✓ 1 #");
    expect(clean("a\tb")).toBe("a    b");
  });
});
