import { describe, expect, it } from "vitest";
import { linkInArgv, parseHandoffLink } from "./handoff-link";

const token = "a".repeat(43);

describe("parseHandoffLink", () => {
  it("reads the code and the state", () => {
    expect(parseHandoffLink(`sodeli://auth?code=${token}&state=${"b".repeat(43)}`)).toEqual({
      code: token,
      state: "b".repeat(43),
    });
  });

  it("refuses other links", () => {
    expect(parseHandoffLink(`sodeli://app/?code=${token}&state=${token}`)).toBeNull();
    expect(parseHandoffLink(`https://auth/?code=${token}&state=${token}`)).toBeNull();
    expect(parseHandoffLink(`sodeli://auth?code=short&state=${token}`)).toBeNull();
    expect(parseHandoffLink(`sodeli://auth?code=${token}`)).toBeNull();
    expect(parseHandoffLink("nonsense")).toBeNull();
  });
});

describe("linkInArgv", () => {
  it("finds the link among the arguments", () => {
    expect(linkInArgv(["/opt/Sodeli/sodeli", "--flag", "sodeli://auth?code=x"])).toBe("sodeli://auth?code=x");
    expect(linkInArgv(["/opt/Sodeli/sodeli"])).toBeUndefined();
  });
});
