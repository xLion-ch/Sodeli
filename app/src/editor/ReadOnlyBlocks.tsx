import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { useComputedColorScheme } from "@mantine/core";
import { useEffect, useState } from "react";
import { useFileServer } from "../store/viewing";
import type { EditorBlock } from "../store/blocks";
import { useStore } from "../store/useStore";
import { codeHighlighting } from "./codeBlocks";
import { EditorFiles, setEditorFiles } from "./files";
import { DICTIONARY, THEMES } from "./look";
import { PageTitles, setLinkContext } from "./pageTitles";
import { type Schema, schema } from "./schema";

/** Blocks as a page shows them, without editing: a version in the page's history. */
export function ReadOnlyBlocks({
  space,
  blocks,
  onOpenPage,
}: {
  space: string;
  blocks: EditorBlock[];
  onOpenPage: (page: string) => void;
}) {
  const store = useStore();
  const fileServer = useFileServer();
  const colorScheme = useComputedColorScheme("light");
  const [files] = useState(() => new EditorFiles(store, space, fileServer));
  useEffect(() => {
    files.open();
    return () => files.close();
  }, [files]);
  const editor = useCreateBlockNote({
    schema,
    dictionary: DICTIONARY,
    resolveFileUrl: files.resolve,
    extensions: [codeHighlighting],
    initialContent: blocks.length > 0 ? (blocks as unknown as Schema["PartialBlock"][]) : undefined,
  });
  // Its images in the text find their files here (InlineImage.tsx).
  setEditorFiles(editor, files);
  const [titles] = useState(() => new PageTitles(store, space));
  setLinkContext(editor, { titles, open: onOpenPage });
  useEffect(() => () => titles.close(), [titles]);

  return (
    <BlockNoteView
      editor={editor}
      editable={false}
      theme={THEMES[colorScheme]}
      slashMenu={false}
      emojiPicker={false}
      sideMenu={false}
      formattingToolbar={false}
      linkToolbar={false}
    />
  );
}
