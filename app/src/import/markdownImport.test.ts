import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { compose } from "../database/dates";
import { zip } from "../export/zip";
import type { EditorBlock } from "../store/blocks";
import { deleteDatabase } from "../store/db";
import { listPages, pageTree } from "../store/pages";
import { LocalStore } from "../store/store";
import { snapshotOf } from "../store/versions";
import { importFiles } from "./importPages";
import {
  markdownToBlocks,
  markFormulas,
  pagesFromFiles,
  type ParseMarkdown,
  resolveLink,
  titleOf,
} from "./markdownImport";
import { unzip } from "./unzip";

/** A stand-in for BlockNote's parser: paragraphs and quotes, with [text](href) links. */
const parse: ParseMarkdown = (markdown) =>
  markdown.split(/\n\n+/).map((part, index): EditorBlock => {
    const quote = part.startsWith("> ");
    const text = quote ? part.slice(2) : part;
    const content = text
      .split(/(\[[^\]]*\]\([^)]*\))/)
      .filter(Boolean)
      .map((piece) => {
        const link = /^\[([^\]]*)\]\(([^)]*)\)$/.exec(piece);
        return link
          ? { type: "link", href: link[2], content: [{ type: "text", text: link[1], styles: {} }] }
          : { type: "text", text: piece, styles: {} };
      });
    return { id: `b${index}-${text.length}`, type: quote ? "quote" : "paragraph", props: {}, content, children: [] };
  });

const texts = (blocks: EditorBlock[]): unknown[] =>
  blocks.map((block) =>
    [block.type, block.content, block.children.length ? texts(block.children) : undefined].filter(
      (x) => x !== undefined,
    ),
  );

describe("formulas", () => {
  it("takes $…$ as a formula, but not a price, an escaped dollar, or code", () => {
    const [paragraph] = markdownToBlocks("Euler: $e^{i\\pi} + 1 = 0$, for $5 or US$6 and \\$7$x$", parse, () => null);
    expect(paragraph!.content).toEqual([
      { type: "text", text: "Euler: ", styles: {} },
      { type: "inlineMath", props: { latex: "e^{i\\pi} + 1 = 0" } },
      { type: "text", text: ", for $5 or US$6 and \\$7$x$", styles: {} },
    ]);
    const [, block, after] = markdownToBlocks("Before\n\n$$\n\\frac{1}{2}\n$$\n\n$$x$$", parse, () => null);
    expect(block).toMatchObject({ type: "math", props: { latex: "\\frac{1}{2}" } });
    expect(after).toMatchObject({ type: "math", props: { latex: "x" } });
    expect(markdownToBlocks("```\n$$\ncode\n$$\n```", parse, () => null)[0]!.type).toBe("paragraph");
    expect(markFormulas("`$a$` and\n```\n$b$\n```\n$c$")).toMatch(/^`\$a\$` and\n```\n\$b\$\n```\n\uE000/);
  });
});

describe("unzip", () => {
  it("reads stored and deflated files, leaving out folders and macOS's extras", async () => {
    const stored = zip([
      { path: "A/A.md", content: "# A\n" },
      { path: "__MACOSX/._A.md", content: "x" },
    ]);
    expect((await unzip(stored)).map((file) => [file.path, new TextDecoder().decode(file.data)])).toEqual([
      ["A/A.md", "# A\n"],
    ]);

    // A deflated entry, as other tools write: the stored one, its data swapped for the deflated bytes.
    const text = new TextEncoder().encode("# Deflated\n\nHello ".repeat(20));
    const deflated = new Uint8Array(
      await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(),
    );
    const archive = zip([{ path: "d.md", content: deflated }]);
    const view = new DataView(archive.buffer);
    const central = view.getUint32(archive.length - 22 + 16, true);
    view.setUint16(8, 8, true);
    view.setUint16(central + 10, 8, true);
    const [file] = await unzip(archive);
    expect(new TextDecoder().decode(file!.data)).toBe(new TextDecoder().decode(text));
  });
});

describe("Markdown import", () => {
  it("takes a page's title and icon from its first heading, else its file's name", () => {
    expect(titleOf("# 🍲 Soup \\#1\n\nHot.", "x")).toEqual({ title: "Soup #1", icon: "🍲", rest: "Hot." });
    expect(titleOf("Just text", "notes")).toEqual({ title: "notes", icon: null, rest: "Just text" });
    expect(titleOf("\uFEFF# Title\r\nLine", "x").title).toBe("Title");
  });

  it("makes folders pages, with their own file inside them or beside them", () => {
    const pages = pagesFromFiles([
      { path: "Recipes/Recipes.md", text: "# Recipes\n\nAll of them." },
      { path: "Recipes/Soup.md", text: "# Soup" },
      { path: "Travel.md", text: "# Travel" },
      { path: "Travel/Rome.md", text: "# Rome" },
      { path: "Loose/Note 10.md", text: "Ten" },
      { path: "Loose/Note 2.md", text: "Two" },
      { path: "image.png", text: "" },
    ]);
    const shape = (list: typeof pages): unknown[] =>
      list.map((page) => (page.children.length ? [page.title, page.markdown, shape(page.children)] : page.title));

    expect(shape(pages)).toEqual([
      ["Loose", null, ["Note 2", "Note 10"]],
      ["Recipes", "All of them.", ["Soup"]],
      ["Travel", "", ["Rome"]],
    ]);
  });

  it("resolves relative links between files", () => {
    expect(resolveLink("A/B.md", "C.md")).toBe("A/C.md");
    expect(resolveLink("A/B/C.md", "../../D%20E.md#part")).toBe("D E.md");
    expect(resolveLink("A.md", "https://example.com")).toBeNull();
    expect(resolveLink("A.md", "#top")).toBeNull();
  });

  it("turns <details> into toggles, emoji quotes into callouts, and links to files into page links", () => {
    const blocks = markdownToBlocks(
      [
        "Intro, see [Soup](Soup.md) and [the web](https://example.com)",
        "",
        "> ⚠️ Careful",
        "",
        "<details>",
        "<summary>Answer &lt;42&gt;</summary>",
        "",
        "Inside",
        "",
        "</details>",
        "",
        "<details>",
        "<summary><strong>Section</strong></summary>",
        "</details>",
      ].join("\n"),
      parse,
      (href) => (href === "Soup.md" ? "soup-page" : null),
    );

    expect(texts(blocks)).toEqual([
      [
        "paragraph",
        [
          { type: "text", text: "Intro, see ", styles: {} },
          { type: "pageLink", props: { page: "soup-page" } },
          { type: "text", text: " and ", styles: {} },
          { type: "link", href: "https://example.com", content: [{ type: "text", text: "the web", styles: {} }] },
        ],
      ],
      ["callout", [{ type: "text", text: "Careful", styles: {} }]],
      [
        "toggleListItem",
        [{ type: "text", text: "Answer <42>", styles: {} }],
        [["paragraph", [{ type: "text", text: "Inside", styles: {} }]]],
      ],
      ["heading", [{ type: "text", text: "Section", styles: {} }]],
    ]);
    expect(blocks[1]!.props).toEqual({ variant: "warning" });
    expect(blocks[3]!.props).toEqual({ level: 2, isToggleable: true });
  });

  it("turns tasks' due dates into due dates, as the export writes them", () => {
    const blocks = markdownToBlocks("Milk 📅 2026-12-05\n\nCall 📅 2026-12-06 14:30 and more", parse, () => null);
    expect(texts(blocks)).toEqual([
      [
        "paragraph",
        [
          { type: "text", text: "Milk ", styles: {} },
          { type: "dueDate", props: { date: "2026-12-05" } },
        ],
      ],
      [
        "paragraph",
        [
          { type: "text", text: "Call ", styles: {} },
          { type: "dueDate", props: { date: compose("2026-12-06", "14:30") } },
          { type: "text", text: " and more", styles: {} },
        ],
      ],
    ]);
  });
});

describe("importFiles", () => {
  const NAME = "sodeli-import-test";
  let store: LocalStore;
  afterEach(async () => {
    store.close();
    await deleteDatabase(NAME);
  });

  it("imports a ZIP as pages after the space's last, with links between them", async () => {
    store = await LocalStore.openNamed(NAME);
    await store.write("s", "existing", "page", { title: "Existing", parent: null, position: "V" });
    const archive = zip([
      { path: "Recipes/Recipes.md", content: "# 🍲 Recipes\n\nSee [Soup](Soup.md)" },
      { path: "Recipes/Soup.md", content: "# Soup\n\nHot" },
    ]);

    const first = await importFiles(store, "s", [{ name: "export.zip", data: archive }], parse);

    const pages = await listPages(store, "s");
    const tree = pageTree(pages).map((page) => [page.title, page.icon, page.children.map((child) => child.title)]);
    expect(tree).toEqual([
      ["Existing", null, []],
      ["Recipes", "🍲", ["Soup"]],
    ]);
    const soup = pages.find((page) => page.title === "Soup")!;
    const recipes = await snapshotOf(store, "s", first!);
    expect(recipes!.blocks[0]!.content).toEqual([
      { type: "text", text: "See ", styles: {} },
      { type: "pageLink", props: { page: soup.id } },
    ]);
    expect(await importFiles(store, "s", [{ name: "picture.png", data: new Uint8Array() }], parse)).toBeNull();
  });

  it("imports a folder: its folders as pages, its other files and hidden ones left out", async () => {
    store = await LocalStore.openNamed(NAME);
    const text = (content: string) => new TextEncoder().encode(content);
    const files = [
      { name: "Notes/Ideas.md", data: text("# Ideas\n\nMany") },
      { name: "Notes/Work/Plan.md", data: text("# Plan") },
      { name: "Notes/Photos/beach.jpg", data: new Uint8Array() },
      { name: "Notes/Photos/Old/hut.jpg", data: new Uint8Array() },
      { name: "Notes/archive.zip", data: new Uint8Array() },
      { name: "Notes/.DS_Store", data: new Uint8Array() },
      { name: "Notes/.git/HEAD", data: new Uint8Array() },
      { name: "Notes/.obsidian/workspace.md", data: text("# Hidden") },
    ];

    const first = await importFiles(store, "s", files, parse);

    const pages = await listPages(store, "s");
    const titles = (list: ReturnType<typeof pageTree>): unknown[] =>
      list.map((page) => (page.children.length ? [page.title, titles(page.children)] : page.title));
    expect(titles(pageTree(pages))).toEqual([["Notes", ["Ideas", ["Photos", ["Old"]], ["Work", ["Plan"]]]]]);
    expect((await snapshotOf(store, "s", first!))!.blocks).toEqual([]);
  });
});
