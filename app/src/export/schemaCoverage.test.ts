import { describe, expect, it } from "vitest";
import { schema } from "../editor/schema";
import type { EditorBlock } from "../store/blocks";
import { blocksToMarkdown } from "./markdown";

/** What each of the schema's blocks becomes, with the text "x": a block added to the schema must be added here. */
const EXPECTED: Record<string, string> = {
  paragraph: "x",
  heading: "# x",
  bulletListItem: "- x",
  numberedListItem: "1. x",
  checkListItem: "- [ ] x",
  toggleListItem: "<details>\n<summary>x</summary>\n</details>",
  quote: "> x",
  codeBlock: "```\nx\n```",
  divider: "---",
  // Markdown has no sheets.
  pageBreak: "",
  callout: "> ℹ️ x",
  // Without a file yet: nothing (markdown.test.ts has them with files).
  image: "",
  video: "",
  audio: "",
  file: "",
  // Without a database yet: nothing (markdown.test.ts has one).
  database: "",
  // Without headings: nothing (markdown.test.ts has some).
  toc: "",
  // Without a page yet: nothing (markdown.test.ts has one).
  linkToPage: "",
  table: "| x |\n| --- |",
  // Without a formula yet: nothing (markdown.test.ts has one).
  math: "",
};

describe("the Markdown export", () => {
  it("writes every block the editor has", () => {
    for (const [type, config] of Object.entries(schema.blockSchema)) {
      const defaults = Object.fromEntries(
        Object.entries(config.propSchema).map(([name, prop]) => [name, (prop as { default?: unknown }).default]),
      );
      const text = [{ type: "text", text: "x", styles: {} }];
      const content =
        config.content === "none"
          ? undefined
          : config.content === "table"
            ? { type: "tableContent", columnWidths: [undefined], rows: [{ cells: [text] }] }
            : text;
      const block: EditorBlock = { id: "b", type, props: defaults, content, children: [] };
      expect([type, blocksToMarkdown([block], { linkTo: () => null, titleOf: () => "" })]).toEqual([
        type,
        EXPECTED[type],
      ]);
    }
  });
});
