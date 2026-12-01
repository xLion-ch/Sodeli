import { describe, expect, it } from "vitest";
import { SHORTCUTS } from "../src/shortcuts/shortcuts";
import { ACCELERATORS } from "./accelerators";

describe("the menu's accelerators", () => {
  it("are the desktop keys of the page's shortcuts that the menu has", () => {
    const fromPage = Object.fromEntries(
      SHORTCUTS.filter((shortcut) => shortcut.menu).map((shortcut) => {
        const keys = Array.isArray(shortcut.desktop) ? shortcut.desktop : [];
        expect(keys).toHaveLength(1);
        return [shortcut.action, keys[0]!.replace(/^Mod\+/, "CmdOrCtrl+")];
      }),
    );
    expect(fromPage).toEqual(ACCELERATORS);
  });
});
