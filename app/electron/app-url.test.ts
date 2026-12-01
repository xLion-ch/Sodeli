import { describe, expect, it } from "vitest";
import { isAppUrl } from "./app-url";

describe("isAppUrl", () => {
  it("matches the app's own scheme and host only", () => {
    expect(isAppUrl("sodeli://app/settings", "sodeli://app/")).toBe(true);
    expect(isAppUrl("sodeli://other/", "sodeli://app/")).toBe(false);
    expect(isAppUrl("foo://app/", "sodeli://app/")).toBe(false);
    expect(isAppUrl("https://app/", "sodeli://app/")).toBe(false);
    expect(isAppUrl("not a url", "sodeli://app/")).toBe(false);
  });

  it("matches Vite's dev server by its port too", () => {
    expect(isAppUrl("http://localhost:5173/login", "http://localhost:5173/")).toBe(true);
    expect(isAppUrl("http://localhost:8080/", "http://localhost:5173/")).toBe(false);
  });
});
