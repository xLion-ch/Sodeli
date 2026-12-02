import { describe, expect, it } from "vitest";
import { isFilter, RELATIVE, readWidths } from "./views";

describe("views", () => {
  it("reads a table's widths: numbers only, rounded into their bounds", () => {
    expect(readWidths({ title: 300.4, a: 10, b: 5000, c: "wide", d: null, e: Number.NaN })).toEqual({
      title: 300,
      a: 60,
      b: 1000,
    });
    expect(readWidths(null)).toEqual({});
    expect(readWidths([200])).toEqual({});
  });

  it("takes relative dates only as they're written", () => {
    expect(["day:0", "day:-3", "week:1", "month:-12", "next:7", "past:30"].every((token) => RELATIVE.test(token))).toBe(
      true,
    );
    expect(["day", "next:-1", "year:1", "day:1.5", "day:12345"].some((token) => RELATIVE.test(token))).toBe(false);
    expect(isFilter({ column: "d", op: "is", value: null, relative: "day:0" })).toBe(true);
    expect(isFilter({ column: "d", op: "is", value: null, relative: "soon" })).toBe(false);
  });
});
