import type { Schema } from "./schema";

/**
 * What an editor's due dates need from the page around it: a picker for one (DuePicker, in PageEditor), opened where
 * the chip is, since BlockNote renders inline content outside the app's React tree.
 */
export interface DueContext {
  edit: (chip: DueChip) => void;
}

/** A due date in the document: its block, which of the block's due dates it is, and its element. */
export interface DueChip {
  block: string;
  index: number;
  date: string;
  anchor: HTMLElement;
}

const contexts = new WeakMap<object, DueContext>();

export function setDueContext(editor: object, context: DueContext): void {
  contexts.set(editor, context);
}

export function dueContext(editor: object): DueContext | undefined {
  return contexts.get(editor);
}

/** The chip a due date's element is, from where it is in the document: its block, and its place among the block's. */
export function chipOf(element: HTMLElement, date: string): DueChip | null {
  const block = element.closest("[data-id]")?.getAttribute("data-id");
  const content = element.closest(".bn-block-content");
  if (!block || !content) return null;
  const index = [...content.querySelectorAll("[data-due]")].indexOf(element);
  return index < 0 ? null : { block, index, date, anchor: element };
}

/**
 * Opens the picker of the due date just put in before the cursor, once BlockNote has drawn its chip, which it does
 * outside React's render: the next frame, or a few later.
 */
export function editInsertedDue(editor: Schema["BlockNoteEditor"], date: string): void {
  const block = editor.getTextCursorPosition().block.id;
  const index = editor.transact((tr) => {
    const { $from } = tr.selection;
    let count = 0;
    $from.parent.forEach((node, offset) => {
      if (node.type.name === "dueDate" && offset < $from.parentOffset) count++;
    });
    return count - 1;
  });
  if (index < 0) return;
  let frames = 10;
  const open = () => {
    const content = editor.domElement?.querySelector(`[data-id="${CSS.escape(block)}"] .bn-block-content`);
    const anchor = content?.querySelectorAll<HTMLElement>("[data-due]")[index];
    if (anchor) dueContext(editor)?.edit({ block, index, date, anchor });
    else if (--frames > 0) requestAnimationFrame(open);
  };
  requestAnimationFrame(open);
}

/** Sets a chip's date, or removes the chip (null), by its block's content, so that it holds however it was redrawn. */
export function setChipDate(editor: Schema["BlockNoteEditor"], chip: DueChip, date: string | null): void {
  const block = editor.getBlock(chip.block);
  if (!block || !Array.isArray(block.content)) return;
  let index = -1;
  const content = block.content.flatMap((item) => {
    if (item.type !== "dueDate" || ++index !== chip.index) return [item];
    return date === null ? [] : [{ ...item, props: { ...item.props, date } }];
  });
  editor.updateBlock(chip.block, { content });
}
