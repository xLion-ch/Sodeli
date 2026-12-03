import { describe, expect, it } from "vitest";
import type { EditorBlock } from "../store/blocks";
import { escape, type MarkdownOptions, pageToMarkdown } from "./markdown";

const OPTIONS: MarkdownOptions = { linkTo: (page) => `${page}.md`, titleOf: (page) => `Page ${page}` };

function text(value: string, styles: Record<string, boolean> = {}) {
  return { type: "text", text: value, styles };
}

function block(
  type: string,
  content: unknown[] = [],
  props: Record<string, unknown> = {},
  children: EditorBlock[] = [],
) {
  return { id: Math.random().toString(36), type, props, content, children } as EditorBlock;
}

function page(blocks: EditorBlock[], title = "Notes", icon: string | null = null): string {
  return pageToMarkdown({ title, icon, cover: null, blocks }, OPTIONS);
}

describe("pageToMarkdown", () => {
  it("writes a formula block between lines of $$", () => {
    expect(page([block("math", undefined, { latex: " \\frac{a}{b} " })])).toBe("# Notes\n\n$$\n\\frac{a}{b}\n$$\n");
  });

  it("writes formulas in the text as $…$, and a dollar of the text escaped", () => {
    expect(
      page([
        block("paragraph", [
          text("It costs $5: "),
          { type: "inlineMath", props: { latex: " e^{i\\pi} + 1 = 0 " } },
          { type: "inlineMath", props: { latex: "" } },
        ]),
      ]),
    ).toBe("# Notes\n\nIt costs \\$5: $e^{i\\pi} + 1 = 0$\n");
  });

  it("writes a table as GitHub's, its first row the header, links and line breaks in its cells", () => {
    const table = {
      id: "t",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        columnWidths: [undefined, undefined],
        headerRows: 1,
        rows: [
          { cells: [[text("Name")], [text("A | B")]] },
          { cells: [[{ type: "pageLink", props: { page: "p" } }], [text("one\ntwo", { bold: true })]] },
          { cells: [{ type: "tableCell", props: {}, content: [text("x")] }] },
        ],
      },
      children: [],
    } as EditorBlock;
    expect(page([table])).toBe(
      "# Notes\n\n| Name | A \\| B |\n| --- | --- |\n| [Page p](p.md) | **one<br>two** |\n| x |   |\n",
    );
  });

  it("starts with the title as a heading, with the icon", () => {
    expect(page([], "Recipes", "🍲")).toBe("# 🍲 Recipes\n");
    expect(page([], "  ")).toBe("# Untitled\n");
  });

  it("writes paragraphs, headings, quotes, dividers and code, a blank line apart", () => {
    expect(
      page([
        block("heading", [text("Intro")], { level: 2 }),
        block("paragraph", [
          text("Some "),
          text("bold", { bold: true }),
          text(" and "),
          text("italic ", { italic: true }),
          text("text."),
        ]),
        block("paragraph", []),
        block("quote", [text("Said "), text("once", { strike: true })]),
        block("divider"),
        block("codeBlock", [text("const a = `b`;\n```")], { language: "javascript" }),
        block("paragraph", [text("Use "), text("npm i", { code: true }), text(".")]),
      ]),
    ).toBe(
      [
        "# Notes",
        "",
        "## Intro",
        "",
        "Some **bold** and *italic* text.",
        "",
        "> Said ~~once~~",
        "",
        "---",
        "",
        "````javascript\nconst a = `b`;\n```\n````",
        "",
        "Use `npm i`.",
        "",
      ].join("\n"),
    );
  });

  it("keeps a list's items together, numbers them, and nests children", () => {
    expect(
      page([
        block("bulletListItem", [text("One")], {}, [block("bulletListItem", [text("One a")])]),
        block("bulletListItem", [text("Two")]),
        block("numberedListItem", [text("First")]),
        block("numberedListItem", [text("Second")], {}, [block("paragraph", [text("More about it")])]),
        block("checkListItem", [text("Done")], { checked: true }),
        block("checkListItem", [text("To do")], { checked: false }),
      ]),
    ).toBe(
      [
        "# Notes",
        "",
        "- One",
        "  - One a",
        "- Two",
        "",
        "1. First",
        "2. Second",
        "   More about it",
        "",
        "- [x] Done",
        "- [ ] To do",
        "",
      ].join("\n"),
    );
  });

  it("writes links, and escapes what would read as Markdown", () => {
    expect(
      page([
        block("paragraph", [
          text("See "),
          { type: "link", href: "https://example.com/a b", content: [text("the site")] },
          text(" or "),
          { type: "pageLink", props: { page: "p1" } },
        ]),
        block("paragraph", [text("# not a heading, *not* bold, 1. not a list")]),
      ]),
    ).toBe(
      [
        "# Notes",
        "",
        "See [the site](<https://example.com/a b>) or [Page p1](p1.md)",
        "",
        "\\# not a heading, \\*not\\* bold, 1. not a list",
        "",
      ].join("\n"),
    );
    expect(escape("1. One\n- Two\n## Three")).toBe("1\\. One\n\\- Two\n\\## Three");
  });

  it("writes callouts as quotes, toggles as <details>, and links to pages as relative links", () => {
    expect(
      page([
        block("callout", [text("Bring "), text("water", { bold: true })], { variant: "warning" }, [
          block("paragraph", [text("And a hat.")]),
        ]),
        block("toggleListItem", [text("Answer <spoiler>")], {}, [block("paragraph", [text("It's 42.")])]),
        block("toggleListItem", [text("Empty")]),
        block("heading", [text("Details")], { level: 2, isToggleable: true }, [block("bulletListItem", [text("One")])]),
        block("paragraph", [{ type: "pageLink", props: { page: "travel/rome" } }]),
      ]),
    ).toBe(
      [
        "# Notes",
        "",
        "> ⚠️ Bring **water**",
        ">",
        "> And a hat.",
        "",
        "<details>",
        "<summary>Answer &lt;spoiler&gt;</summary>",
        "",
        "It's 42.",
        "",
        "</details>",
        "",
        "<details>",
        "<summary>Empty</summary>",
        "</details>",
        "",
        "<details>",
        "<summary><strong>Details</strong></summary>",
        "",
        "- One",
        "",
        "</details>",
        "",
        "[Page travel/rome](travel/rome.md)",
        "",
      ].join("\n"),
    );
  });

  it("writes images as images and other files, video and audio too, as links, by their names, and leaves out blocks without a file", () => {
    const url = "sodeli-file:AAAAAAAAAAAAAAAAAAAAAA";
    expect(
      page([
        block("image", undefined, { url, name: "Beach (1).jpg", caption: "At *noon*" }),
        block("image", undefined, { url, name: "plain.png", caption: "" }),
        block("file", undefined, { url, name: "Notes.pdf", caption: "The minutes" }),
        block("video", undefined, { url, name: "clip.mp4", caption: "" }),
        block("file", undefined, { url: "", name: "", caption: "" }),
        block("file", undefined, { url, name: "", caption: "" }),
      ]),
    ).toBe(
      "# Notes\n\n" +
        "![At \\*noon\\*](<Beach%20(1).jpg>)\n\n" +
        "![plain.png](plain.png)\n\n" +
        "[Notes.pdf](Notes.pdf)\n\nThe minutes\n\n" +
        "[clip.mp4](clip.mp4)\n\n" +
        "[file](file)\n",
    );
  });

  it("writes an inline database as a link to its own file", () => {
    expect(page([block("database", undefined, { database: "tasks" })])).toBe("# Notes\n\n[Page tasks](tasks.md)\n");
  });

  it("writes tasks' due dates as tasks in Markdown do", () => {
    const due = (date: string) => ({ type: "dueDate", props: { date } });
    expect(page([block("checkListItem", [text("Milk "), due("2026-12-05")])])).toBe(
      "# Notes\n\n- [ ] Milk 📅 2026-12-05\n",
    );
  });

  it("writes a link-to-page block as a relative link of its own", () => {
    expect(page([block("linkToPage", undefined, { page: "trip" }), block("linkToPage", undefined, { page: "" })])).toBe(
      "# Notes\n\n[Page trip](trip.md)\n",
    );
  });

  it("keeps a list apart from the paragraph before it, and drops spaces at the ends of lines", () => {
    expect(page([block("paragraph", [text("Before ")]), block("bulletListItem", [text("Item")])])).toBe(
      "# Notes\n\nBefore\n\n- Item\n",
    );
  });

  it("writes a table of contents as links to the headings' anchors, nested by level, three layers deep", () => {
    const markdown = page(
      [
        block("toc"),
        block("heading", [text("Notes")], { level: 2 }),
        block("heading", [text("Über uns!")], { level: 3 }),
        block("toggleListItem", [text("More")], {}, [block("heading", [text("Inside")], { level: 3 })]),
        block("heading", [text("Folded")], { level: 2, isToggleable: true }),
        block("heading", [text("Deep")], { level: 4 }),
        block("heading", [text("Deeper")], { level: 5 }),
        block("heading", [text("Notes")], { level: 2 }),
      ],
      "Notes",
    );
    expect(markdown.split("\n\n")[1]).toBe(
      [
        "- [Notes](#notes-1)",
        "  - [Über uns!](#über-uns)",
        "  - [Inside](#inside)",
        "- Folded",
        "    - [Deep](#deep)",
        "- [Notes](#notes-2)",
      ].join("\n"),
    );
    expect(page([block("toc")])).toBe("# Notes\n");
  });

  it("writes a table of contents' title, its layers and its numbers, as its settings say", () => {
    const markdown = page([
      block("toc", [], { depth: 1, numbered: true, title: "Contents" }),
      block("heading", [text("One")], { level: 1 }),
      block("heading", [text("Inside")], { level: 2 }),
      block("heading", [text("Two")], { level: 1 }),
    ]);
    expect(markdown.split("\n\n").slice(1, 3)).toEqual(["**Contents**", "- [1 One](#one)\n- [2 Two](#two)"]);
  });

  it("starts a page's headings with their numbers where it numbers them, and links to them so", () => {
    const markdown = pageToMarkdown(
      {
        title: "Notes",
        icon: null,
        cover: null,
        numberHeadings: true,
        blocks: [
          block("toc"),
          block("heading", [text("One")], { level: 1 }),
          block("heading", [text("Inside")], { level: 2 }),
        ],
      },
      OPTIONS,
    );
    expect(markdown).toBe("# Notes\n\n- [1 One](#1-one)\n  - [1.1 Inside](#11-inside)\n\n# 1 One\n\n## 1.1 Inside\n");
  });

  it("writes an image in the text as one in Markdown, beside the page", () => {
    const markdown = pageToMarkdown(
      {
        title: "Notes",
        icon: null,
        cover: null,
        blocks: [
          block("paragraph", [
            text("See "),
            { type: "inlineImage", props: { url: "sodeli-file:x", name: "cat.png", width: 40 } },
          ]),
        ],
      },
      { ...OPTIONS, fileTo: (url, name) => (url === "sodeli-file:x" ? name : null) },
    );
    expect(markdown).toBe("# Notes\n\nSee ![cat.png](cat.png)\n");
  });
});
