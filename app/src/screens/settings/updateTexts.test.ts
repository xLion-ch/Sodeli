import { describe, expect, it } from "vitest";
import { updateErrorText, updateLogText, updateStepText } from "./updateTexts";

describe("update texts", () => {
  it("names every error the updater gives, and any other as a failure", () => {
    for (const code of [
      "unreachable",
      "signature",
      "checksum",
      "too-large",
      "package-invalid",
      "files",
      "not-writable",
      "php",
      "format",
      "busy",
      "manifest-invalid",
    ]) {
      expect(updateErrorText(code), code).not.toBe(updateErrorText("something-new"));
    }
    expect(updateErrorText("extension:zip")).toBe(updateErrorText("extension:sodium"));
  });

  it("writes the log's entries, and keeps ones it doesn't know as they are", () => {
    expect(updateLogText({ event: "installed", version: "0.3.140", detail: "0.3.120" })).toContain("0.3.140");
    expect(updateLogText({ event: "unheard-of", version: "1.0.0", detail: "" })).toBe("unheard-of 1.0.0");
    expect(updateStepText("tidy")).not.toBe("tidy");
    expect(updateStepText("later")).toBe("later");
  });
});
