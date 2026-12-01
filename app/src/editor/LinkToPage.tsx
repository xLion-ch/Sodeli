import { createReactBlockSpec } from "@blocknote/react";
import { LinkToPageView } from "./LinkToPageView";

/**
 * A block linking to another page of the space, on a line of its own: the page's icon and title as they are now, and
 * the page opens when it's clicked. The slash menu's "Link to page", or typing "[[", offers the pages (linkMenu.tsx).
 * The block lists the page in its `links`, as page links in the text do (store/blocks.ts).
 */
export const createLinkToPage = createReactBlockSpec(
  { type: "linkToPage", propSchema: { page: { default: "" } }, content: "none" },
  {
    render: ({ block, editor }) => <LinkToPageView page={block.props.page} editor={editor} />,
  },
);
