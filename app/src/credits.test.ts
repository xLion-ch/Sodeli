import { describe, expect, it } from "vitest";
import LICENSE_TEXT from "../../LICENSE?raw";
import { CREDITS, LICENSE } from "./credits";

const components = CREDITS.flatMap((group) => group.components);

describe("credits", () => {
  it("names the licence the LICENSE file holds", () => {
    expect(LICENSE.name).toBe("Apache License 2.0");
    expect(LICENSE_TEXT).toContain("Apache License\n                           Version 2.0");
  });

  it("gives every component a name and a web address", () => {
    for (const { name, url } of components) {
      expect(name.trim(), url).not.toBe("");
      expect(url, name).toMatch(/^https:\/\//);
    }
  });
});
