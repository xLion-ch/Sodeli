import { createReactBlockSpec } from "@blocknote/react";
import { TOC_PROPS } from "./toc";
import { TableOfContentsView } from "./TableOfContentsView";

/**
 * A table of contents: the page's headings, as many layers as its settings say (3 unless set), indented by level, kept
 * up to date as the page changes. Clicking one scrolls to it. Its settings (toc.ts's TocSettings) open from its gear:
 * its layers, numbers, a title, and how a PDF shows it. It has no text of its own; the exports list the same headings.
 */
export const createTableOfContents = createReactBlockSpec(
  { type: "toc", propSchema: TOC_PROPS, content: "none" },
  {
    render: ({ editor, block }) => <TableOfContentsView editor={editor} block={block} />,
  },
);
