import { describe, expect, it } from "vitest";
import { readWidths } from "./views";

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
});
