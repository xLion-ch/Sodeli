/**
 * Keyboard shortcuts as text, such as "Mod+Shift+N": matched against key events and shown to the user. "Mod" is Cmd on
 * Apple's systems (macOS, and iPadOS and iOS, whose keyboards have Cmd too) and Ctrl everywhere else; "Ctrl" is the
 * Control key everywhere. Pure, so that it's unit tested.
 *
 * A letter is matched by the character typed, so that Cmd+Z stays on the key marked Z on a German or Swiss keyboard,
 * and by the physical key when the character isn't a Latin letter (Option on a Mac turns N into "˜", a Cyrillic layout
 * types "т"). Digits and punctuation match by either, so that Cmd+[ works on the key where US keyboards have "[" as
 * well as wherever a layout types "[", and "/" matches with or without the Shift a layout needs for it.
 */

/** The fields of a key event a shortcut looks at, which KeyboardEvent and React's both have. */
export interface KeyEventLike {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  getModifierState?: (key: "AltGraph") => boolean;
}

interface Parsed {
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

/** Any of the digits 1 to 9, for "go to tab n". */
export const DIGITS = "1…9";

const PUNCTUATION_CODES: Record<string, string> = {
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  "/": "Slash",
};

export function parse(shortcut: string): Parsed {
  const parts = shortcut.split("+");
  // "Mod++" would be "+": no shortcut uses it.
  const key = parts.pop() ?? "";
  return {
    mod: parts.includes("Mod"),
    ctrl: parts.includes("Ctrl"),
    alt: parts.includes("Alt"),
    shift: parts.includes("Shift"),
    key,
  };
}

/** Whether the system's keyboards have Cmd: macOS, iPadOS (which says "MacIntel" in desktop mode) and iOS. */
export function isApplePlatform(platform: string): boolean {
  return /^(Mac|iPhone|iPad|iPod)/.test(platform);
}

/** Whether `event` is `shortcut`, exactly: no modifier more or less. */
export function matches(shortcut: string, event: KeyEventLike, apple: boolean): boolean {
  if (event.isComposing) return false;
  const want = parse(shortcut);
  const meta = want.mod && apple;
  const ctrl = want.ctrl || (want.mod && !apple);
  if (event.metaKey !== meta || event.ctrlKey !== ctrl || event.altKey !== want.alt) return false;
  // AltGr types characters, such as "[" or "@" on a Swiss keyboard, which Windows reports as Ctrl+Alt.
  if (!apple && event.getModifierState?.("AltGraph")) return false;

  const key = want.key;
  if (key === DIGITS) return event.shiftKey === want.shift && digit(event) !== null;
  if (/^[A-Z]$/.test(key)) {
    if (event.shiftKey !== want.shift) return false;
    return /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() === key : event.code === `Key${key}`;
  }
  if (/^[0-9]$/.test(key)) return event.shiftKey === want.shift && (event.key === key || event.code === `Digit${key}`);
  const code = PUNCTUATION_CODES[key];
  if (code) {
    // The character itself, with whatever Shift the layout needs, or the key where US keyboards have it.
    if (event.key === key) return true;
    return event.shiftKey === want.shift && event.code === code;
  }
  return event.shiftKey === want.shift && event.key === key;
}

/** The digit 1 to 9 pressed, by the key's place, as layouts such as French type digits with Shift; else null. */
export function digit(event: Pick<KeyEventLike, "key" | "code">): number | null {
  const match = /^Digit([1-9])$/.exec(event.code) ?? /^([1-9])$/.exec(event.key);
  return match ? Number(match[1]) : null;
}

const APPLE_SYMBOLS: Record<string, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Mod: "⌘" };

const KEY_NAMES: Record<string, { apple: string; other: string }> = {
  ArrowUp: { apple: "↑", other: "↑" },
  ArrowDown: { apple: "↓", other: "↓" },
  ArrowLeft: { apple: "←", other: "←" },
  ArrowRight: { apple: "→", other: "→" },
  Enter: { apple: "↩", other: "Enter" },
  Escape: { apple: "Esc", other: "Esc" },
  Tab: { apple: "⇥", other: "Tab" },
  " ": { apple: "Space", other: "Space" },
};

/**
 * A shortcut as the system writes it: "⌘⇧N" on Apple's, in their order (Control, Option, Shift, Command), and
 * "Ctrl+Shift+N" elsewhere.
 */
export function format(shortcut: string, apple: boolean): string {
  const { mod, ctrl, alt, shift, key } = parse(shortcut);
  const name = KEY_NAMES[key]?.[apple ? "apple" : "other"] ?? key;
  if (apple) {
    const symbols = [ctrl && "Ctrl", alt && "Alt", shift && "Shift", mod && "Mod"]
      .filter((part): part is string => part !== false)
      .map((part) => APPLE_SYMBOLS[part]!);
    return symbols.join("") + name;
  }
  return [ctrl || mod ? "Ctrl" : null, alt ? "Alt" : null, shift ? "Shift" : null, name]
    .filter((part) => part !== null)
    .join("+");
}
