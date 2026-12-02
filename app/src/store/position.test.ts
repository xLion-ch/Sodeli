import { describe, expect, it } from "vitest";
import sharedPositions from "../../../server/tests/fixtures/positions.json?raw";
import { compare, POSITION, positionBetween, positionsBetween } from "./position";

describe("positionBetween", () => {
  it("places keys between their neighbours", () => {
    const first = positionBetween(null, null);
    const after = positionBetween(first, null);
    const before = positionBetween(null, first);
    const middle = positionBetween(first, after);

    expect([after, middle, before, first].sort()).toEqual([before, first, middle, after]);
  });

  it("always finds room, also between adjacent keys and at the very start", () => {
    let low: string | null = null;
    let high: string | null = null;
    for (let i = 0; i < 200; i++) {
      const key = positionBetween(low, high);
      expect(key).toMatch(POSITION);
      if (low !== null) expect(key > low).toBe(true);
      if (high !== null) expect(key < high).toBe(true);
      if (i % 2) low = key;
      else high = key;
    }
    let start: string | null = null;
    for (let i = 0; i < 100; i++) {
      const key = positionBetween(null, start);
      if (start !== null) expect(key < start).toBe(true);
      expect(key).toMatch(POSITION);
      start = key;
    }
  });

  it("grows keys by one digit every 31 appends or so", () => {
    let last: string | null = null;
    for (let i = 0; i < 1000; i++) last = positionBetween(last, null);

    expect(last!.length).toBeLessThanOrEqual(34);
  });

  it("refuses keys out of order", () => {
    expect(() => positionBetween("b", "a")).toThrow();
    expect(() => positionBetween("a0", null)).toThrow();
  });

  it("makes several keys at once, in order", () => {
    const keys = positionsBetween("a", "b", 5);

    expect(keys).toEqual([...keys].sort());
    expect(keys.every((key) => key > "a" && key < "b")).toBe(true);
  });
});

describe("compare", () => {
  it("sorts by position, then by id", () => {
    const records = [
      { id: "z", position: "a" },
      { id: "b", position: "V" },
      { id: "a", position: "V" },
    ];

    expect(records.sort(compare).map((r) => r.id)).toEqual(["a", "b", "z"]);
  });
});

/** The keys the server makes too (server/src/Sync/Position.php), for rows made in calendar apps. */
describe("positions as the server makes them", () => {
  const { cases } = JSON.parse(sharedPositions) as {
    cases: { before: string | null; after: string | null; key: string }[];
  };

  it.each(cases)("between $before and $after", ({ before, after, key }) => {
    expect(positionBetween(before, after)).toBe(key);
  });
});
