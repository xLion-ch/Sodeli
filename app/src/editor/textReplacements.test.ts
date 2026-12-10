import { describe, expect, it } from "vitest";
import { activeReplacements, BUILT_IN, replacementFor } from "./textReplacements";

const all = activeReplacements([], []);

/** The text after typing `typed`, one character after another, from `start`. */
function type(start: string, typed: string, replacements = all): string {
  let text = start;
  for (const character of typed) {
    const found = replacementFor(text, character, replacements);
    text = found ? text.slice(0, text.length - found.remove) + found.insert : text + character;
  }
  return text;
}

describe("text replacements", () => {
  it("replaces Sodeli's own as their last character is typed", () => {
    expect(type("", "a -> b")).toBe("a → b");
    expect(type("", "a <- b <-> c => d")).toBe("a ← b ↔ c ⇒ d");
    expect(type("", "wait...")).toBe("wait…");
    expect(type("", "x <= 1, y >= 2, z != 3 +-4")).toBe("x ≤ 1, y ≥ 2, z ≠ 3 ±4");
    expect(type("", "(c) (r) (tm)")).toBe("© ® ™");
    expect(type("", "yes--no")).toBe("yes—no");
  });

  it("leaves dashes at a block's start, where a divider may come", () => {
    expect(type("", "---")).toBe("---");
    expect(type("", "a -- b")).toBe("a — b");
  });

  it("leaves those turned off, and makes <-> one arrow even without <-", () => {
    const some = activeReplacements(["arrowRight", "arrowLeft"], []);
    expect(type("", "a -> b", some)).toBe("a -> b");
    expect(type("", "a <-> b", some)).toBe("a ↔ b");
    expect(new Set(BUILT_IN.map(({ id }) => id)).size).toBe(BUILT_IN.length - 1);
  });

  it("replaces the account's own ending in a word as a word of its own, once something else follows", () => {
    const own = activeReplacements([], [{ from: "mfg", to: "Mit freundlichen Grüssen" }]);
    expect(type("", "mfg", own)).toBe("mfg");
    expect(type("", "mfg,", own)).toBe("Mit freundlichen Grüssen,");
    expect(type("", "x mfg ", own)).toBe("x Mit freundlichen Grüssen ");
    expect(type("", "amfg ", own)).toBe("amfg ");
    expect(type("", "mfgs ", own)).toBe("mfgs ");
  });

  it("replaces the account's own ending in a sign at once, the longest first", () => {
    const own = activeReplacements(
      ["emDash"],
      [
        { from: ":)", to: "🙂" },
        { from: "-->", to: "⟶" },
      ],
    );
    expect(type("", "hi :)", own)).toBe("hi 🙂");
    expect(type("", "a --> b", own)).toBe("a ⟶ b");
  });
});
