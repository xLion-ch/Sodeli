import type { Schema } from "./schema";

/**
 * Copying the line the cursor is in, as a code editor does: Mod+C with nothing selected copies the cursor's block
 * alone (its kind, props and text, not the blocks nested in it), Mod+X cuts it, and pasting that, with nothing
 * selected, puts it above the cursor's block rather than into its text. Other apps get it as HTML and Markdown.
 */

/** The clipboard's type for a copied line: the block as JSON, which only a page's editor reads. */
export const LINE_TYPE = "application/x-sodeli-line";

type Editor = Schema["BlockNoteEditor"];
type Block = Schema["Block"];

/** The block a line copy takes: one with text, at a cursor, not a code block's, whose lines are its own. */
function cursorLine(editor: Editor): Block | null {
  if (!editor.prosemirrorState.selection.empty) return null;
  const block = editor.getTextCursorPosition().block;
  if (!Array.isArray(block.content) || block.type === "codeBlock") return null;
  return block;
}

/** The block as it's copied: without its id, which a pasted one gets anew, nor what's nested in it. */
function copied(block: Block): Schema["PartialBlock"] {
  return { type: block.type, props: block.props, content: block.content } as Schema["PartialBlock"];
}

/** Copies the cursor's line, with nothing selected. Whether it did. */
export function copyLine(editor: Editor, event: ClipboardEvent): boolean {
  const block = cursorLine(editor);
  if (!block || !event.clipboardData) return false;
  const line = copied(block);
  event.preventDefault();
  event.clipboardData.clearData();
  event.clipboardData.setData(LINE_TYPE, JSON.stringify(line));
  event.clipboardData.setData("text/html", editor.blocksToHTMLLossy([line]));
  event.clipboardData.setData("text/plain", editor.blocksToMarkdownLossy([line]).trim());
  return true;
}

/** Cuts the cursor's line, with nothing selected: as copyLine, and then removes it. Whether it did. */
export function cutLine(editor: Editor, event: ClipboardEvent): boolean {
  const block = cursorLine(editor);
  if (!block || !copyLine(editor, event)) return false;
  removeLine(editor, block);
  return true;
}

/**
 * Copies, or with `cut` cuts, the cursor's line for Mod+C or Mod+X, through the browser's copy command rather than the
 * key's own: Safari, on the iPad above all, sends no copy event for the key with nothing selected, but does for the
 * command, which a key press may give. Whether it did, so that the key does nothing more.
 */
export function lineKey(editor: Editor, cut: boolean): boolean {
  const block = cursorLine(editor);
  if (!block) return false;
  let done = false;
  // WebKit enables copying with nothing selected where the page asks for it, by cancelling "beforecopy".
  const enable = (event: Event) => event.preventDefault();
  const write = (event: ClipboardEvent) => {
    done = copyLine(editor, event);
    // Not BlockNote's own, which would copy nothing.
    if (done) event.stopImmediatePropagation();
  };
  document.addEventListener("beforecopy", enable, true);
  document.addEventListener("copy", write, true);
  try {
    // Deprecated, yet the only way to the clipboard's own event, with a type of Sodeli's own, on every browser.
    document.execCommand("copy");
  } finally {
    document.removeEventListener("beforecopy", enable, true);
    document.removeEventListener("copy", write, true);
  }
  if (done && cut) removeLine(editor, block);
  return done;
}

/**
 * Removes a cut line: the blocks nested in it stay, a level out, in its place. The cursor goes to the line that takes
 * its place, or failing that to the one before; a page's only line is left empty.
 */
function removeLine(editor: Editor, block: Block): void {
  editor.transact(() => {
    const next = block.children[0] ?? editor.getNextBlock(block);
    const before = editor.getPrevBlock(block) ?? editor.getParentBlock(block);
    if (!next && !before) {
      const [empty] = editor.replaceBlocks([block], [{ type: "paragraph" }]).insertedBlocks;
      if (empty) editor.setTextCursorPosition(empty, "start");
      return;
    }
    editor.replaceBlocks([block], block.children);
    if (next) editor.setTextCursorPosition(next, "start");
    else editor.setTextCursorPosition(before!, "end");
  });
}

/** Pastes a copied line above the cursor's block, with nothing selected. Whether it did. */
export function pasteLine(editor: Editor, event: ClipboardEvent): boolean {
  if (!editor.prosemirrorState.selection.empty) return false;
  const data = event.clipboardData?.getData(LINE_TYPE);
  if (!data) return false;
  let line: unknown;
  try {
    line = JSON.parse(data);
  } catch {
    return false;
  }
  if (typeof line !== "object" || line === null || typeof (line as { type?: unknown }).type !== "string") return false;
  const { type, props, content } = line as Record<string, unknown>;
  if (!((type as string) in editor.schema.blockSchema)) return false;
  event.preventDefault();
  const block = editor.getTextCursorPosition().block;
  editor.insertBlocks([{ type, props, content } as Schema["PartialBlock"]], block, "before");
  return true;
}
