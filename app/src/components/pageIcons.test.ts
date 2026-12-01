import { describe, expect, it } from "vitest";
import { emojiOf, iconValue, parseIcon } from "./pageIcons";

describe("page icons", () => {
  it("reads an icon in a colour back from its value", () => {
    const value = iconValue("rocket", "violet");
    expect(value).toBe("icon:rocket:violet");
    expect(parseIcon(value)).toMatchObject({ kind: "icon", name: "rocket", color: "violet" });
    expect(emojiOf(value)).toBeNull();
  });

  it("keeps an emoji from before icons as it is", () => {
    expect(parseIcon("🍕")).toEqual({ kind: "emoji", emoji: "🍕" });
    expect(emojiOf("🍕")).toBe("🍕");
  });

  it("shows an icon or a colour it doesn't know as none", () => {
    expect(parseIcon("icon:from-the-future:teal")).toBeNull();
    expect(parseIcon("icon:rocket:mauve")).toBeNull();
    expect(parseIcon(null)).toBeNull();
    expect(parseIcon("")).toBeNull();
  });
});
