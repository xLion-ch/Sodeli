import { describe, expect, it } from "vitest";
import LICENSE_TEXT from "../../LICENSE?raw";
import README from "../../README.md?raw";
import { CREDITS, LICENSE } from "./credits";

const components = CREDITS.flatMap((group) => group.components);

/** A section of the readme, from its heading to the next of its level. */
function section(heading: string): string | undefined {
  return README.split(new RegExp(`^## ${heading}$`, "m"))[1]?.split(/^## /m)[0];
}

describe("credits", () => {
  it("links the same projects as README.md's Credits", () => {
    const credits = section("Credits");
    expect(credits, "README.md has a Credits section").toBeDefined();
    const links = [...credits!.matchAll(/\]\((https?:[^)]+)\)/g)].map((match) => match[1]);
    expect(links.toSorted()).toEqual(components.map((component) => component.url).toSorted());
  });

  it("names the licence README.md's License names", () => {
    expect(section("License")).toContain(LICENSE.name);
    expect(LICENSE_TEXT).toContain("Apache License\n                           Version 2.0");
  });

  it("gives every component a name and a web address", () => {
    for (const { name, url } of components) {
      expect(name.trim(), url).not.toBe("");
      expect(url, name).toMatch(/^https:\/\//);
    }
  });
});
