import { describe, expect, it } from "vitest";
import { formatSize } from "./size";

describe("formatSize", () => {
  it("writes sizes by 1024s, in the language", () => {
    expect(formatSize(50 * 1024 * 1024, "en")).toBe("50 MB");
    expect(formatSize(1.5 * 1024 ** 3, "en")).toBe("1.5 GB");
    expect(formatSize(2048, "de")).toBe("2 kB");
    expect(formatSize(1.25 * 1024 * 1024, "fr")).toMatch(/^1,3\sMo$/);
    expect(formatSize(12, "en")).toBe("12 bytes");
  });
});
