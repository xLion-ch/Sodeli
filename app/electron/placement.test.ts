import { describe, expect, it } from "vitest";
import { CASCADE_STEP, parsePlacement, placeWindow } from "./placement";

const primary = { x: 0, y: 25, width: 1440, height: 875 };
const second = { x: 1440, y: 0, width: 1920, height: 1080 };
const size = { width: 1280, height: 840 };

describe("parsePlacement", () => {
  it("reads what it stored, and nothing malformed", () => {
    expect(parsePlacement({ x: 10, y: 20, width: 800, height: 600, maximized: true })).toEqual({
      bounds: { x: 10, y: 20, width: 800, height: 600 },
      maximized: true,
    });
    expect(parsePlacement({ x: 10, y: 20, width: 0, height: 600 })).toBeNull();
    expect(parsePlacement({ x: "10", y: 20, width: 800, height: 600 })).toBeNull();
    expect(parsePlacement(null)).toBeNull();
  });
});

describe("placeWindow", () => {
  it("centres the first window on the primary display", () => {
    expect(placeWindow(null, size, [primary, second], [])).toEqual({ x: 80, y: 43, ...size });
  });

  it("goes back where it was, on the display that showed most of it", () => {
    const remembered = { x: 1600, y: 100, width: 1000, height: 700 };

    expect(placeWindow(remembered, size, [primary, second], [])).toEqual(remembered);
  });

  it("moves onto the primary display when its display is gone", () => {
    const remembered = { x: 1600, y: 100, width: 1000, height: 700 };

    expect(placeWindow(remembered, size, [primary], [])).toEqual({ x: 220, y: 113, width: 1000, height: 700 });
  });

  it("shrinks to fit a smaller display", () => {
    const remembered = { x: 1440, y: 0, width: 1920, height: 1080 };
    const smaller = { x: 1440, y: 0, width: 1280, height: 800 };

    expect(placeWindow(remembered, size, [primary, smaller], [])).toEqual(smaller);
  });

  it("cascades from a window in the same place, and starts over past the display's edge", () => {
    const small = { width: 800, height: 600 };
    const first = placeWindow(null, small, [primary], []);

    expect(placeWindow(null, small, [primary], [first])).toEqual({
      x: first.x + CASCADE_STEP,
      y: first.y + CASCADE_STEP,
      ...small,
    });
    expect(placeWindow(null, size, [primary], [{ x: 80, y: 43, ...size }])).toEqual({ x: 0, y: 25, ...size });
  });
});
