import { createReactBlockSpec } from "@blocknote/react";
import { TableOfContentsView } from "./TableOfContentsView";

/**
 * A table of contents: the page's headings of levels 1 to 3, indented by level, kept up to date as the page changes.
 * Clicking one scrolls to it. It has no settings and no text of its own; the exports list the same headings (toc.ts).
 */
export const createTableOfContents = createReactBlockSpec(
  { type: "toc", propSchema: {}, content: "none" },
  {
    render: ({ editor }) => <TableOfContentsView editor={editor} />,
  },
);
