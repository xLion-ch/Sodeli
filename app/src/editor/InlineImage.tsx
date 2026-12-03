import { createReactInlineContentSpec } from "@blocknote/react";
import { INLINE_IMAGE } from "../store/inlineImages";
import { filesOf, imageOpener } from "./files";
import { InlineImageView } from "./InlineImageView";

/**
 * An image in the text (store/inlineImages.ts), from the slash menu's "Inline image", or pasted or dropped into a line
 * that has text. It's shown at its own size, up to the column's width, until its corner's handle is dragged: then at
 * the width it was given. Its file is the page's, as an image block's is (files.ts). Plain elements, not Mantine's:
 * BlockNote renders inline content outside the MantineProvider.
 */
export const InlineImage = createReactInlineContentSpec(
  {
    type: INLINE_IMAGE,
    propSchema: { url: { default: "" }, name: { default: "" }, width: { default: 0 } },
    content: "none",
  },
  {
    render: ({ inlineContent, editor, updateInlineContent }) => {
      const { url, name, width } = inlineContent.props;
      return (
        <InlineImageView
          url={url}
          name={name}
          width={width}
          resolve={(url) => filesOf(editor)?.resolve(url) ?? Promise.resolve("")}
          editable={editor.isEditable}
          onOpen={imageOpener(editor) && (() => imageOpener(editor)?.(url))}
          onResize={(next) =>
            updateInlineContent({ type: INLINE_IMAGE, props: { ...inlineContent.props, width: next } })
          }
        />
      );
    },
  },
);
