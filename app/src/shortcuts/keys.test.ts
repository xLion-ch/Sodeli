import { describe, expect, it } from "vitest";
import { digit, format, isApplePlatform, type KeyEventLike, matches } from "./keys";

function key(key: string, code: string, modifiers: Partial<KeyEventLike> = {}): KeyEventLike {
  return { key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...modifiers };
}

describe("keyboard shortcuts", () => {
  it("knows Apple's systems, the iPad's desktop mode among them", () => {
    expect(isApplePlatform("MacIntel")).toBe(true);
    expect(isApplePlatform("iPad")).toBe(true);
    expect(isApplePlatform("iPhone")).toBe(true);
    expect(isApplePlatform("Win32")).toBe(false);
    expect(isApplePlatform("Linux x86_64")).toBe(false);
  });

  it("takes Cmd as Mod on Apple's systems, Ctrl elsewhere, and not the other", () => {
    expect(matches("Mod+K", key("k", "KeyK", { metaKey: true }), true)).toBe(true);
    expect(matches("Mod+K", key("k", "KeyK", { ctrlKey: true }), true)).toBe(false);
    expect(matches("Mod+K", key("k", "KeyK", { ctrlKey: true }), false)).toBe(true);
    expect(matches("Mod+K", key("k", "KeyK", { metaKey: true }), false)).toBe(false);
    // Ctrl is Control on a Mac too.
    expect(matches("Ctrl+Tab", key("Tab", "Tab", { ctrlKey: true }), true)).toBe(true);
    expect(matches("Ctrl+Tab", key("Tab", "Tab", { metaKey: true }), true)).toBe(false);
  });

  it("wants exactly the modifiers named", () => {
    expect(matches("Mod+N", key("N", "KeyN", { metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(matches("Mod+Shift+N", key("N", "KeyN", { metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(matches("Mod+N", key("n", "KeyN", { metaKey: true, altKey: true }), true)).toBe(false);
  });

  it("matches letters by the character, or by the key where it types no Latin letter", () => {
    // A German keyboard's Z is where a US one has Y.
    expect(matches("Mod+Z", key("z", "KeyY", { ctrlKey: true }), false)).toBe(true);
    // Option turns N into a dead key on a Mac.
    expect(matches("Mod+Alt+N", key("Dead", "KeyN", { metaKey: true, altKey: true }), true)).toBe(true);
    expect(matches("Mod+Alt+T", key("†", "KeyT", { metaKey: true, altKey: true }), true)).toBe(true);
    // A Cyrillic layout.
    expect(matches("Mod+F", key("а", "KeyF", { ctrlKey: true }), false)).toBe(true);
  });

  it("matches punctuation by the character, with the Shift a layout needs, or by its key", () => {
    expect(matches("Mod+[", key("[", "BracketLeft", { metaKey: true }), true)).toBe(true);
    // Swiss German: the key where US keyboards have "[" types "ü"; "/" is Shift+7.
    expect(matches("Mod+[", key("ü", "BracketLeft", { metaKey: true }), true)).toBe(true);
    expect(matches("Mod+/", key("/", "Digit7", { metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(matches("Mod+/", key("?", "Slash", { metaKey: true, shiftKey: true }), true)).toBe(false);
  });

  it("leaves AltGr's characters alone on Windows", () => {
    const altGr = { ...key("[", "BracketLeft", { ctrlKey: true, altKey: true }), getModifierState: () => true };
    expect(matches("Mod+Alt+[", altGr, false)).toBe(false);
  });

  it("matches digits by their key, as French layouts type them with Shift", () => {
    expect(matches("Mod+1…9", key("&", "Digit1", { metaKey: true }), true)).toBe(true);
    expect(matches("Mod+1…9", key("0", "Digit0", { metaKey: true }), true)).toBe(false);
    expect(digit(key("&", "Digit1"))).toBe(1);
    expect(digit(key("9", "Numpad9"))).toBe(9);
    expect(digit(key("a", "KeyA"))).toBeNull();
  });

  it("matches named keys", () => {
    expect(matches("Mod+Enter", key("Enter", "Enter", { ctrlKey: true }), false)).toBe(true);
    expect(matches("Escape", key("Escape", "Escape"), true)).toBe(true);
    expect(matches("Escape", key("Escape", "Escape", { shiftKey: true }), true)).toBe(false);
  });

  it("ignores keys typed while composing", () => {
    expect(matches("Mod+K", key("k", "KeyK", { metaKey: true, isComposing: true }), true)).toBe(false);
  });

  it("writes them as each system does", () => {
    expect(format("Mod+Shift+N", true)).toBe("⇧⌘N");
    expect(format("Mod+Shift+N", false)).toBe("Ctrl+Shift+N");
    expect(format("Mod+Alt+N", true)).toBe("⌥⌘N");
    expect(format("Ctrl+Tab", true)).toBe("⌃⇥");
    expect(format("Ctrl+Shift+Tab", false)).toBe("Ctrl+Shift+Tab");
    expect(format("Mod+Enter", false)).toBe("Ctrl+Enter");
    expect(format("Mod+1…9", true)).toBe("⌘1…9");
    expect(format(" ", false)).toBe("Space");
  });
});
