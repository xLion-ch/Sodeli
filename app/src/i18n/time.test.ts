import { describe, expect, it, vi } from "vitest";

vi.stubGlobal("navigator", { languages: ["en"] });
const { timeAgo } = await import("./time");

describe("timeAgo", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");

  it("says how long ago, in the largest unit that fits", () => {
    expect(timeAgo("2026-11-30T11:59:40Z", now, "en")).toBe("this minute");
    expect(timeAgo("2026-11-30T11:57:00Z", now, "en")).toBe("3 minutes ago");
    expect(timeAgo("2026-11-30T09:00:00Z", now, "en")).toBe("3 hours ago");
    expect(timeAgo("2026-11-29T10:00:00Z", now, "en")).toBe("yesterday");
    expect(timeAgo("2026-09-30T12:00:00Z", now, "en")).toBe("2 months ago");
  });

  it("speaks the page's language", () => {
    expect(timeAgo("2026-11-30T09:00:00Z", now, "de")).toBe("vor 3 Stunden");
  });
});
