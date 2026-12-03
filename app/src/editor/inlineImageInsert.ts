import { TextSelection } from "prosemirror-state";
import { INLINE_IMAGE } from "../store/inlineImages";
import { filesOf } from "./files";
import type { Schema } from "./schema";

/** The images among files pasted or dropped. */
export function imageFiles(data: DataTransfer | null): File[] {
  return [...(data?.files ?? [])].filter((file) => file.type.startsWith("image/"));
}

/**
 * Whether the cursor is where an image goes into the text: in a line that has text already, not in code. An image
 * pasted or dropped into an empty line stays BlockNote's image block.
 */
export function inlineSpotAtCursor(editor: Schema["BlockNoteEditor"]): boolean {
  const { $from } = editor.prosemirrorState.selection;
  return isInlineSpot($from.parent);
}

/** The position in the text at a point of the window, if an image dropped there goes into the text. */
export function inlineSpotAt(editor: Schema["BlockNoteEditor"], left: number, top: number): number | null {
  const found = editor.prosemirrorView.posAtCoords({ left, top });
  if (!found) return null;
  const $pos = editor.prosemirrorState.doc.resolve(found.pos);
  return isInlineSpot($pos.parent) ? found.pos : null;
}

function isInlineSpot(node: { inlineContent: boolean; content: { size: number }; type: { spec: { code?: boolean } } }) {
  return node.inlineContent && node.content.size > 0 && node.type.spec.code !== true;
}

/** Whether images go into the text here: where the server offers image blocks, as their files are the same. */
export function takesInlineImages(editor: Schema["BlockNoteEditor"]): boolean {
  return filesOf(editor)?.offers("image") ?? false;
}

/**
 * Keeps images as the page's files and puts them into the text, at the cursor or at `at`, one after the other. One the
 * server wouldn't take is left out, as the page says (files.ts).
 */
export async function insertInlineImages(
  editor: Schema["BlockNoteEditor"],
  images: File[],
  at?: number,
): Promise<void> {
  const files = filesOf(editor);
  if (!files) return;
  if (at !== undefined) {
    const view = editor.prosemirrorView;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
  }
  for (const image of images) {
    let url: string | Record<string, unknown>;
    try {
      url = await files.upload(image);
    } catch {
      continue;
    }
    if (typeof url !== "string") continue;
    editor.insertInlineContent([{ type: INLINE_IMAGE, props: { url, name: image.name, width: 0 } }]);
  }
  editor.focus();
}

/** The slash menu's "Inline image": an image picked from the device, into the text at the cursor. */
export function pickInlineImage(editor: Schema["BlockNoteEditor"]): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.addEventListener("change", () => {
    const picked = imageFiles({ files: input.files } as DataTransfer);
    if (picked.length > 0) void insertInlineImages(editor, picked);
  });
  input.click();
}
