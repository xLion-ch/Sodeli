import { describe, expect, it } from "vitest";
import { parseDueQuery } from "./dueMenu";

// Tuesday, 1 December 2026, at 10:00.
const NOW = new Date(2026, 11, 1, 10, 0);

describe("parseDueQuery", () => {
  it("reads a time alone, for today and the other days offered", () => {
    expect(parseDueQuery("14:00", NOW)).toEqual({ day: null, time: "14:00", words: "" });
    expect(parseDueQuery("9:30", NOW)).toEqual({ day: null, time: "09:30", words: "" });
    expect(parseDueQuery("tomorrow 9:30", NOW)).toEqual({ day: null, time: "09:30", words: "tomorrow" });
  });

  it("reads a day with a time, a day without a year being the next one", () => {
    expect(parseDueQuery("29.1. 14:00", NOW)).toEqual({ day: "2027-01-29", time: "14:00", words: "" });
    expect(parseDueQuery("14:00 24.12.", NOW)).toEqual({ day: "2026-12-24", time: "14:00", words: "" });
    expect(parseDueQuery("2026-12-24", NOW)).toEqual({ day: "2026-12-24", time: null, words: "" });
    expect(parseDueQuery("1.12.", NOW)).toEqual({ day: "2026-12-01", time: null, words: "" });
  });

  it("leaves what isn't a day or a time as words", () => {
    expect(parseDueQuery("25:00", NOW)).toEqual({ day: null, time: null, words: "25:00" });
    expect(parseDueQuery("31.2.", NOW)).toEqual({ day: null, time: null, words: "31.2." });
    expect(parseDueQuery("next", NOW)).toEqual({ day: null, time: null, words: "next" });
  });
});
