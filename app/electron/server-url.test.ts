import { describe, expect, it } from "vitest";
import { parseServerUrl } from "./server-url";

describe("parseServerUrl", () => {
  it("takes the origin, with HTTPS unless it says otherwise", () => {
    expect(parseServerUrl("notes.example.ch")).toBe("https://notes.example.ch");
    expect(parseServerUrl(" https://notes.example.ch/login?x=1 ")).toBe("https://notes.example.ch");
    expect(parseServerUrl("http://localhost:8080")).toBe("http://localhost:8080");
    expect(parseServerUrl("HTTPS://Notes.Example.CH:8443/")).toBe("https://notes.example.ch:8443");
  });

  it("refuses anything that isn't an http or https server", () => {
    for (const value of [
      "",
      "   ",
      "ftp://example.ch",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://",
      42,
      null,
    ]) {
      expect(parseServerUrl(value), String(value)).toBeNull();
    }
    expect(parseServerUrl("https://user:secret@example.ch")).toBeNull();
  });
});
