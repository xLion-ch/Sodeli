import { describe, expect, it } from "vitest";
import { isServerTooOld } from "./compatibility";

describe("isServerTooOld", () => {
  it("compares the server's API with the one the app needs", () => {
    expect(isServerTooOld({ api: 1 }, 1)).toBe(false);
    expect(isServerTooOld({ api: 2 }, 1)).toBe(false);
    expect(isServerTooOld({ api: 1 }, 2)).toBe(true);
  });

  it("takes a server that doesn't tell as of API 0", () => {
    expect(isServerTooOld({}, 0)).toBe(false);
    expect(isServerTooOld({}, 1)).toBe(true);
  });
});
