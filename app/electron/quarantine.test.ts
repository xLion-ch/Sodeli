import { describe, expect, it } from "vitest";
import { quarantineValue, ZONE_IDENTIFIER } from "./quarantine";

describe("quarantineValue", () => {
  it("names a download, its time in hex seconds and the app", () => {
    expect(quarantineValue(Date.UTC(2026, 11, 13) + 999)).toBe(
      `0081;${(Date.UTC(2026, 11, 13) / 1000).toString(16)};Sodeli;`,
    );
  });
});

describe("ZONE_IDENTIFIER", () => {
  it("puts the file in the Internet zone", () => {
    expect(ZONE_IDENTIFIER).toBe("[ZoneTransfer]\r\nZoneId=3\r\n");
  });
});
