import { describe, expect, it } from "vitest";
import { dayOf, endOfDay, today, yearAhead } from "./linkDates";

describe("link dates", () => {
  it("ends a link at the midnight after its day, and shows that day again", () => {
    const end = endOfDay("2026-12-24");
    expect(end).toBe(new Date(2026, 11, 25).getTime());
    expect(dayOf(new Date(end).toISOString())).toBe("2026-12-24");
    expect(dayOf(new Date(endOfDay("2026-12-31")).toISOString())).toBe("2026-12-31");
  });

  it("lets a link end a year from today at most", () => {
    expect(yearAhead(new Date(2026, 11, 13, 16))).toBe("2027-12-13");
    expect(yearAhead(new Date(2028, 1, 29))).toBe("2029-03-01");
  });

  it("knows today", () => {
    expect(today(new Date(2026, 1, 3, 23, 30))).toBe("2026-02-03");
  });
});
