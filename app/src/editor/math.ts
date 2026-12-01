import { createExtension } from "@blocknote/core";
import { InputRule, inputRules } from "prosemirror-inputrules";
import { NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import temml from "temml";
import "./temml.css";
import type { Schema } from "./schema";

/**
 * LaTeX formulas, drawn by Temml as MathML, which browsers lay out with the system's math font: inline in the text
 * (InlineMath.tsx), typed as `$…$`, and as blocks of their own (MathBlock.tsx). Temml doesn't trust the formula: no
 * links, classes or styles from it.
 */
export function mathMarkup(latex: string, display: boolean, xml = false): string {
  try {
    return temml.renderToString(latex, {
      displayMode: display,
      throwOnError: false,
      trust: false,
      annotate: true,
      xml,
    });
  } catch {
    return "";
  }
}

/**
 * A formula typed into the text: `$`, then the formula, which neither starts nor ends with a space, then `$`. A `$`
 * after a letter, a digit or a backslash isn't one, so that "US$5" and "\$" stay text.
 */
export const INLINE_MATH = /(^|[^\\$\w])\$([^\s$](?:[^$]*[^\s$\\])?)\$$/;

/** Turns `$…$` into an inline formula as its closing `$` is typed; not in code. */
export const inlineMathTyping = createExtension({
  key: "inlineMathTyping",
  prosemirrorPlugins: [
    inputRules({
      rules: [
        new InputRule(INLINE_MATH, (state, match, start, end) => {
          const type = state.schema.nodes.inlineMath;
          if (
            !type ||
            state.doc
              .resolve(start)
              .marks()
              .some((mark) => mark.type.name === "code")
          )
            return null;
          return state.tr.replaceWith(start + match[1]!.length, end, type.create({ latex: match[2] }));
        }),
      ],
    }),
  ],
});

/**
 * What an editor's inline formulas need from the page around it: their editor (MathEditor, in PageEditor), opened
 * where the formula is, since BlockNote renders inline content outside the app's React tree.
 */
export interface MathContext {
  edit: (chip: MathChip) => void;
}

/** An inline formula in the document: its block, which of the block's formulas it is, and its element. */
export interface MathChip {
  block: string;
  index: number;
  latex: string;
  anchor: HTMLElement;
  /**
   * Opened by the keyboard: the formula's position in the document, and the side the cursor goes on from once it's
   * closed (MathEditor), the way it was going, unless an arrow leaves it the other way.
   */
  keyboard?: { pos: number; side: "before" | "after" };
}

const contexts = new WeakMap<object, MathContext>();

export function setMathContext(editor: object, context: MathContext): void {
  contexts.set(editor, context);
}

export function mathContext(editor: object): MathContext | undefined {
  return contexts.get(editor);
}

/** The formula an element is, from where it is in the document. */
export function mathChipOf(element: HTMLElement, latex: string): MathChip | null {
  const block = element.closest("[data-id]")?.getAttribute("data-id");
  const content = element.closest(".bn-block-content");
  if (!block || !content) return null;
  const index = [...content.querySelectorAll("[data-inline-math]")].indexOf(element);
  return index < 0 ? null : { block, index, latex, anchor: element };
}

/** Sets an inline formula, or removes it (null), by its block's content. */
export function setChipLatex(editor: Schema["BlockNoteEditor"], chip: MathChip, latex: string | null): void {
  const block = editor.getBlock(chip.block);
  if (!block || !Array.isArray(block.content)) return;
  let index = -1;
  const content = block.content.flatMap((item) => {
    if (item.type !== "inlineMath" || ++index !== chip.index) return [item];
    return latex === null ? [] : [{ ...item, props: { ...item.props, latex } }];
  });
  editor.updateBlock(chip.block, { content });
}

/** Puts an empty inline formula at the cursor and opens it, as the slash menu's "Inline formula" does. */
export function insertInlineMath(editor: Schema["BlockNoteEditor"]): void {
  const block = editor.getTextCursorPosition().block.id;
  editor.insertInlineContent([{ type: "inlineMath", props: { latex: "" } }]);
  requestAnimationFrame(() => {
    const element = [
      ...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(block)}"] [data-inline-math=""]`),
    ].at(-1);
    const chip = element && mathChipOf(element, "");
    if (chip) mathContext(editor)?.edit(chip);
  });
}

/** A formula block's element asks to be edited (MathBlockView), as the cursor arrives on it. */
export const MATH_BLOCK_EDIT = "sodeli-math-edit";

/**
 * The cursor goes into formulas: an arrow that would step over an inline one puts the cursor past it and opens its
 * source (MathEditor), and one that lands on a formula block opens its source in place (MathBlockView).
 */
export const mathArrowKeys = createExtension(({ editor }) => {
  let arrowed = false;
  return {
    key: "mathArrowKeys",
    prosemirrorPlugins: [
      new Plugin({
        props: {
          handleKeyDown(view, event) {
            arrowed = false;
            if (!editor.isEditable || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
            if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return false;
            arrowed = true;
            const { selection } = view.state;
            if (!selection.empty || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return false;
            const right = event.key === "ArrowRight";
            const node = right ? selection.$from.nodeAfter : selection.$from.nodeBefore;
            if (node?.type.name !== "inlineMath") return false;
            const pos = right ? selection.from : selection.from - node.nodeSize;
            const dom = view.nodeDOM(pos);
            const element =
              dom instanceof HTMLElement
                ? dom.matches("[data-inline-math]")
                  ? dom
                  : dom.querySelector<HTMLElement>("[data-inline-math]")
                : null;
            const chip = element ? mathChipOf(element, String(node.attrs.latex ?? "")) : null;
            if (!chip) return false;
            arrowed = false;
            const past = right ? pos + node.nodeSize : pos;
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, past)));
            mathContext(editor)?.edit({ ...chip, keyboard: { pos, side: right ? "after" : "before" } });
            return true;
          },
        },
        view: () => ({
          update(view, previous) {
            if (!arrowed || view.state.selection.eq(previous.selection)) return;
            arrowed = false;
            const { selection } = view.state;
            if (!(selection instanceof NodeSelection) || selection.node.type.name !== "math") return;
            const dom = view.nodeDOM(selection.from);
            const block = dom instanceof HTMLElement ? dom.querySelector("[data-math-block]") : null;
            block?.dispatchEvent(new CustomEvent(MATH_BLOCK_EDIT));
          },
        }),
      }),
    ],
  };
});

/**
 * Puts the cursor back into the text beside an inline formula the keyboard opened, once it's closed: where it came
 * from, or the side an arrow left it by. A formula removed leaves the cursor where it was.
 */
export function leaveInlineMath(
  editor: Schema["BlockNoteEditor"],
  keyboard: NonNullable<MathChip["keyboard"]>,
  removed: boolean,
  exit: "before" | "after" | null,
): void {
  const view = editor.prosemirrorView;
  const side = exit ?? keyboard.side;
  const pos = removed || side === "before" ? keyboard.pos : keyboard.pos + 1;
  editor.focus();
  if (pos <= view.state.doc.content.size) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
  }
}
