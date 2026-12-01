import { describe, expect, it } from "vitest";
import {
  activate,
  closeTab,
  cycle,
  follow,
  moveTab,
  newTabs,
  nth,
  openTab,
  parseTabs,
  reopen,
  type Tab,
  TABS_MAX,
} from "./tabs";

function tab(id: string): Tab {
  return { id, path: `/${id}` };
}

describe("tabs", () => {
  it("follows navigation in the active tab", () => {
    const state = openTab(newTabs("/", "a"), "/settings", "b");
    expect(follow(state, "/spaces/s/pages/p")).toEqual({
      tabs: [
        { id: "a", path: "/" },
        { id: "b", path: "/spaces/s/pages/p" },
      ],
      active: "b",
    });
    expect(follow(state, "/settings")).toBe(state);
  });

  it("opens a tab right of the active one", () => {
    let state = openTab(newTabs("/", "a"), "/x", "b");
    state = activate(state, "a");
    state = openTab(state, "/y", "c");
    expect(state.tabs.map((tab) => tab.id)).toEqual(["a", "c", "b"]);
    expect(state.active).toBe("c");
  });

  it("closes the oldest beyond the most", () => {
    let state = newTabs("/", "0");
    for (let i = 1; i <= TABS_MAX; i++) state = openTab(state, `/${i}`, String(i));
    expect(state.tabs).toHaveLength(TABS_MAX);
    expect(state.tabs[0]!.id).toBe("1");
    expect(state.active).toBe(String(TABS_MAX));
  });

  it("closes a tab, making its neighbour active, and keeps the last", () => {
    let state = openTab(openTab(newTabs("/", "a"), "/x", "b"), "/y", "c");
    state = activate(state, "b");
    expect(closeTab(state, "b")).toMatchObject({ active: "c" });
    expect(closeTab(state, "a")).toMatchObject({ active: "b" });
    state = activate(state, "c");
    expect(closeTab(state, "c")).toMatchObject({ active: "b" });
    const one = newTabs("/", "a");
    expect(closeTab(one, "a")).toBe(one);
  });

  it("reads back only valid tabs", () => {
    const state = openTab(newTabs("/", "a"), "/x", "b");
    expect(parseTabs(JSON.stringify(state))).toEqual(state);
    expect(parseTabs(null)).toBeNull();
    expect(parseTabs("{")).toBeNull();
    expect(parseTabs(JSON.stringify({ tabs: [], active: "a" }))).toBeNull();
    expect(
      parseTabs(
        JSON.stringify({
          tabs: [
            { id: "a", path: "https://evil.example" },
            { id: "c", path: "//evil.example" },
            { id: "b", path: "/" },
          ],
          active: "a",
        }),
      ),
    ).toEqual({ tabs: [{ id: "b", path: "/" }], active: "b" });
  });

  it("goes to the next and previous tab, round the ends", () => {
    const state = activate(openTab(openTab(newTabs("/", "a"), "/x", "b"), "/y", "c"), "a");
    expect(cycle(state, 1).active).toBe("b");
    expect(cycle(state, -1).active).toBe("c");
    expect(cycle(activate(state, "c"), 1).active).toBe("a");
    expect(cycle(newTabs("/", "a"), 1).active).toBe("a");
  });

  it("goes to the nth tab, and 9 to the last", () => {
    const state = openTab(openTab(newTabs("/", "a"), "/x", "b"), "/y", "c");
    expect(nth(state, 1).active).toBe("a");
    expect(nth(state, 2).active).toBe("b");
    expect(nth(state, 9).active).toBe("c");
    expect(nth(state, 5)).toBe(state);
  });

  it("moves a tab among the others, keeping the active one", () => {
    const state = { tabs: [tab("a"), tab("b"), tab("c")], active: "b" };
    const order = (next: typeof state) => next.tabs.map(({ id }) => id);
    expect(order(moveTab(state, "a", 2))).toEqual(["b", "c", "a"]);
    expect(order(moveTab(state, "c", 0))).toEqual(["c", "a", "b"]);
    expect(order(moveTab(state, "b", 9))).toEqual(["a", "c", "b"]);
    expect(moveTab(state, "a", 2).active).toBe("b");
    expect(moveTab(state, "x", 0)).toBe(state);
  });

  it("reopens a closed tab where it was", () => {
    const state = openTab(openTab(newTabs("/", "a"), "/x", "b"), "/y", "c");
    const closed = closeTab(state, "b");
    expect(reopen(closed, { id: "b", path: "/x" }, 1)).toEqual(activate(state, "b"));
    expect(reopen(closeTab(closed, "c"), { id: "c", path: "/y" }, 2).tabs.map((tab) => tab.id)).toEqual(["a", "c"]);
  });
});
