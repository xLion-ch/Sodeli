import { describe, expect, it } from "vitest";
import { compose } from "./dates";
import { at, clock, layoutBars, layoutDay, moveTo, snap, timedOf } from "./week";

const week = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];

describe("week", () => {
  it("writes and snaps minutes", () => {
    expect(clock(9 * 60 + 5)).toBe("09:05");
    expect(snap(9 * 60 + 7)).toBe(9 * 60);
    expect(snap(9 * 60 + 8)).toBe(9 * 60 + 15);
    expect(at("2026-11-30", 14 * 60 + 30)).toBe(compose("2026-11-30", "14:30"));
    expect(at("2026-11-30", 24 * 60)).toBe(compose("2026-12-01", "00:00"));
  });

  it("puts times of one day on the grid, and days and longer times above it", () => {
    expect(timedOf({ start: "2026-11-30", end: null })).toBeNull();
    expect(timedOf({ start: compose("2026-11-30", "09:00"), end: null })).toEqual({
      day: "2026-11-30",
      start: 540,
      end: 600,
      open: true,
    });
    expect(timedOf({ start: compose("2026-11-30", "23:30"), end: null })?.end).toBe(1440);
    expect(timedOf({ start: compose("2026-11-30", "09:00"), end: compose("2026-11-30", "10:30") })?.end).toBe(630);
    expect(timedOf({ start: compose("2026-11-30", "22:00"), end: compose("2026-12-01", "00:00") })?.end).toBe(1440);
    expect(timedOf({ start: compose("2026-11-30", "22:00"), end: compose("2026-12-01", "01:00") })).toBeNull();
    expect(timedOf({ start: compose("2026-11-30", "09:00"), end: "2026-12-02" })).toBeNull();
    // An end before the start counts as none.
    expect(timedOf({ start: compose("2026-11-30", "09:00"), end: compose("2026-11-30", "08:00") })?.open).toBe(true);
  });

  it("lays blocks that overlap side by side", () => {
    const placed = layoutDay([
      { id: "a", start: 540, end: 600 },
      { id: "b", start: 570, end: 660 },
      { id: "c", start: 610, end: 700 },
      { id: "d", start: 800, end: 860 },
    ]);
    expect(placed.get("a")).toEqual({ column: 0, columns: 2 });
    expect(placed.get("b")).toEqual({ column: 1, columns: 2 });
    expect(placed.get("c")).toEqual({ column: 0, columns: 2 });
    expect(placed.get("d")).toEqual({ column: 0, columns: 1 });
    // Short blocks take room for their title.
    expect(
      layoutDay([
        { id: "e", start: 0, end: 5 },
        { id: "f", start: 10, end: 20 },
      ]).get("f"),
    ).toEqual({
      column: 1,
      columns: 2,
    });
  });

  it("lays bars in lanes, cut to the week", () => {
    const bars = layoutBars(
      [
        { id: "a", value: { start: "2026-11-28", end: "2026-12-01" } },
        { id: "b", value: { start: "2026-12-01", end: null } },
        { id: "c", value: { start: "2026-12-02", end: "2026-12-09" } },
        { id: "d", value: { start: "2026-12-10", end: null } },
      ],
      week,
    );
    expect(bars).toEqual([
      { id: "a", lane: 0, from: 0, to: 1, before: true, after: false },
      { id: "b", lane: 1, from: 1, to: 1, before: false, after: false },
      { id: "c", lane: 0, from: 2, to: 6, before: false, after: true },
    ]);
  });

  it("moves a time, keeping its length", () => {
    const value = { start: compose("2026-11-30", "09:00"), end: compose("2026-11-30", "10:30") };
    expect(moveTo(value, "2026-12-02", 14 * 60)).toEqual({
      start: compose("2026-12-02", "14:00"),
      end: compose("2026-12-02", "15:30"),
    });
    expect(moveTo({ start: value.start, end: null }, "2026-12-01", 60)).toEqual({
      start: compose("2026-12-01", "01:00"),
      end: null,
    });
  });
});
