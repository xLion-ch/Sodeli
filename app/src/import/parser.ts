import { BlockNoteEditor } from "@blocknote/core";
import { schema } from "../editor/schema";
import type { EditorBlock } from "../store/blocks";
import type { ParseMarkdown } from "./markdownImport";

/** BlockNote's Markdown parser, on an editor that's never shown, with the app's blocks. */
export function blockNoteParser(): ParseMarkdown {
  const editor = BlockNoteEditor.create({ schema });
  return (markdown) => editor.tryParseMarkdownToBlocks(markdown) as unknown as EditorBlock[];
}
