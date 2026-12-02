import { describe, expect, it } from "vitest";
import { isOtherBuild } from "./pageUpdate";

describe("isOtherBuild", () => {
  it("takes the service worker's message for another build", () => {
    expect(isOtherBuild({ type: "sodeli-build", build: "b" }, "a")).toBe(true);
  });

  it("ignores the same build, an empty one, and other messages", () => {
    expect(isOtherBuild({ type: "sodeli-build", build: "a" }, "a")).toBe(false);
    expect(isOtherBuild({ type: "sodeli-build", build: "" }, "a")).toBe(false);
    expect(isOtherBuild({ type: "other", build: "b" }, "a")).toBe(false);
    expect(isOtherBuild({ type: "sodeli-build", build: 1 }, "a")).toBe(false);
    expect(isOtherBuild(null, "a")).toBe(false);
    expect(isOtherBuild("sodeli-build", "a")).toBe(false);
  });

  it("never in a page without a build, as in development", () => {
    expect(isOtherBuild({ type: "sodeli-build", build: "b" }, "")).toBe(false);
  });
});
