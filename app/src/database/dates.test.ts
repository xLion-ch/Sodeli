import { describe, expect, it } from "vitest";
import {
  addDays,
  compose,
  dayOf,
  daysBetween,
  daysOf,
  formatDateValue,
  hasTime,
  monthWeeks,
  relativeDays,
  shiftDate,
  weekOf,
  timeOf,
} from "./dates";

describe("dates", () => {
  it("keeps a day as a day, and a time with this device's offset", () => {
    expect(compose("2026-11-30", null)).toBe("2026-11-30");
    const timed = compose("2026-11-30", "14:30");
    expect(timed).toMatch(/^2026-11-30T14:30[+-]\d{2}:\d{2}$/);
    expect(hasTime(timed)).toBe(true);
    expect(dayOf(timed)).toBe("2026-11-30");
    expect(timeOf(timed)).toBe("14:30");
    expect(timeOf("2026-11-30")).toBeNull();
  });

  it("writes dates as the language does", () => {
    expect(formatDateValue({ start: "2026-11-30", end: null }, "en-GB")).toBe("30 Nov 2026");
    expect(formatDateValue({ start: "2026-11-30", end: "2026-12-02" }, "de-CH")).toBe("30.11.2026 → 02.12.2026");
  });

  it("spans the days from start to end, and an end before the start counts as none", () => {
    expect(daysOf({ start: "2026-11-30", end: "2026-12-02" })).toEqual({ first: "2026-11-30", last: "2026-12-02" });
    expect(daysOf({ start: "2026-11-30", end: "2026-11-01" })).toEqual({ first: "2026-11-30", last: "2026-11-30" });
  });
});

describe("calendar days", () => {
  it("moves dates by days, keeping their times and their length", () => {
    expect(addDays("2026-11-30", 2)).toBe("2026-12-02");
    expect(daysBetween("2026-11-30", "2026-12-02")).toBe(2);
    expect(shiftDate({ start: "2026-11-30", end: "2026-12-01" }, -1)).toEqual({
      start: "2026-11-29",
      end: "2026-11-30",
    });
    const timed = shiftDate({ start: compose("2026-03-28", "10:00"), end: null }, 2);
    expect([dayOf(timed.start), timeOf(timed.start)]).toEqual(["2026-03-30", "10:00"]);
  });

  it("lays out a month's weeks from Monday", () => {
    const weeks = monthWeeks("2026-11-15");
    expect(weeks[0]![0]).toBe("2026-10-26");
    expect(weeks.at(-1)!.at(-1)).toBe("2026-12-06");
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });

  it("makes a day's week, from its Monday to its Sunday", () => {
    expect(weekOf("2026-12-02")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(weekOf("2026-11-30")[0]).toBe("2026-11-30");
    expect(weekOf("2026-12-06")[0]).toBe("2026-11-30");
  });

  it("counts days, weeks, months and spans from today", () => {
    const today = "2026-12-02";
    expect(relativeDays("day:0", today)).toEqual({ first: today, last: today });
    expect(relativeDays("day:-3", today)).toEqual({ first: "2026-11-29", last: "2026-11-29" });
    expect(relativeDays("week:0", today)).toEqual({ first: "2026-11-30", last: "2026-12-06" });
    expect(relativeDays("week:1", today)).toEqual({ first: "2026-12-07", last: "2026-12-13" });
    expect(relativeDays("month:0", today)).toEqual({ first: "2026-12-01", last: "2026-12-31" });
    expect(relativeDays("month:1", today)).toEqual({ first: "2027-01-01", last: "2027-01-31" });
    expect(relativeDays("month:-10", today)).toEqual({ first: "2026-02-01", last: "2026-02-28" });
    expect(relativeDays("next:7", today)).toEqual({ first: today, last: "2026-12-09" });
    expect(relativeDays("past:7", today)).toEqual({ first: "2026-11-25", last: today });
    expect(relativeDays("soon", today)).toBeNull();
  });
});
