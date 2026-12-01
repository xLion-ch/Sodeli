import { createReactInlineContentSpec } from "@blocknote/react";
import { PageLinkView } from "./PageLinkView";

/**
 * A link to another page of the space, in the text: it shows the page's title as it is now, and opens the page when
 * clicked (PageLinkView). Typing "@" offers the pages to link to (linkMenu.tsx). The block holding it lists the page in
 * its `links`, for the pages that link here (store/blocks.ts).
 */
export const PageLink = createReactInlineContentSpec(
  {
    type: "pageLink",
    propSchema: { page: { default: "" } },
    content: "none",
  },
  {
    render: ({ inlineContent, editor }) => <PageLinkView page={inlineContent.props.page} editor={editor} />,
  },
);
