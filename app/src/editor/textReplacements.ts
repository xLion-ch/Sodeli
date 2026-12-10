import { createExtension } from "@blocknote/core";
import { Plugin } from "prosemirror-state";
import { REPLACEMENT_FROM_MAX } from "../store/accountSettings";

/**
 * Replacements while typing: "->" becomes "→" as its ">" is typed. Sodeli's own, each of which the account may turn
 * off, and the account's own ones (store/accountSettings.ts). One that ends in a letter or a digit ("mfg") is replaced
 * once a space or a punctuation mark follows it, which stays, and only as a word of its own; the others at once. Never
 * in code.
 */
export interface Replacement {
  from: string;
  to: string;
}

/**
 * Sodeli's own, by id, all on unless turned off; the settings show each id's first. "<->" may come as "←>", once "<-"
 * became "←".
 */
export const BUILT_IN: readonly (Replacement & { id: string })[] = [
  { id: "arrowRight", from: "->", to: "→" },
  { id: "arrowLeft", from: "<-", to: "←" },
  { id: "arrowBoth", from: "<->", to: "↔" },
  { id: "arrowBoth", from: "←>", to: "↔" },
  { id: "doubleArrow", from: "=>", to: "⇒" },
  { id: "emDash", from: "--", to: "—" },
  { id: "ellipsis", from: "...", to: "…" },
  { id: "lessOrEqual", from: "<=", to: "≤" },
  { id: "greaterOrEqual", from: ">=", to: "≥" },
  { id: "notEqual", from: "!=", to: "≠" },
  { id: "plusMinus", from: "+-", to: "±" },
  { id: "copyright", from: "(c)", to: "©" },
  { id: "registered", from: "(r)", to: "®" },
  { id: "trademark", from: "(tm)", to: "™" },
];

/** The longest text replaced (store/accountSettings.ts). */
const FROM_MAX = REPLACEMENT_FROM_MAX;

/** The replacements in effect: the account's own first, then Sodeli's that aren't turned off. */
export function activeReplacements(off: readonly string[], own: readonly Replacement[]): Replacement[] {
  return [...own.filter(({ from }) => from !== ""), ...BUILT_IN.filter(({ id }) => !off.includes(id))];
}

const WORD = /[\p{L}\p{N}_]/u;

/**
 * What typing `typed` after `before` (the block's text up to the cursor) replaces: how many characters before the
 * cursor go, and what takes their place, with the typed text. Null for nothing. The longest match wins.
 */
export function replacementFor(
  before: string,
  typed: string,
  replacements: readonly Replacement[],
): { remove: number; insert: string } | null {
  const text = before + typed;
  const sorted = [...replacements].sort((a, b) => b.from.length - a.from.length);
  for (const { from, to } of sorted) {
    if (from === "") continue;
    const wordEnd = WORD.test(from.at(-1)!);
    // Ends in a word: replaced when a character other than a word's follows it, which stays.
    const ending = wordEnd ? (typed.length === 1 && !WORD.test(typed) ? text.slice(0, -1) : null) : text;
    if (ending === null || !ending.endsWith(from)) continue;
    // Starts as a word: only as a word of its own ("mfg", not "amfg").
    const previous = ending.slice(0, -from.length).at(-1);
    if (WORD.test(from[0]!) && previous !== undefined && WORD.test(previous)) continue;
    // A dash is one only after something: "--" at a block's start may still become a divider.
    if (from === "--" && (previous === undefined || previous === "-")) continue;
    const kept = wordEnd ? typed : "";
    return { remove: from.length + kept.length - typed.length, insert: to + kept };
  }
  return null;
}

/** An editor's replacements, which its extension reads as text is typed (PageEditor). */
const current = new WeakMap<object, readonly Replacement[]>();

export function setReplacements(editor: object, replacements: readonly Replacement[]): void {
  current.set(editor, replacements);
}

/** Replaces as text is typed; not in code blocks, inline code or while a composition is going on. */
export const textReplacements = createExtension(({ editor }) => ({
  key: "textReplacements",
  prosemirrorPlugins: [
    new Plugin({
      props: {
        handleTextInput(view, from, to, typed) {
          const replacements = current.get(editor);
          if (!replacements || replacements.length === 0 || view.composing) return false;
          const $from = view.state.doc.resolve(from);
          if ($from.parent.type.spec.code || $from.marks().some((mark) => mark.type.name === "code")) return false;
          const offset = $from.parentOffset;
          const before = $from.parent.textBetween(Math.max(0, offset - FROM_MAX - 1), offset, undefined, "￼");
          const found = replacementFor(before, typed, replacements);
          if (!found || found.remove < 0 || found.remove > before.length) return false;
          view.dispatch(view.state.tr.insertText(found.insert, from - found.remove, to));
          return true;
        },
      },
    }),
  ],
}));
