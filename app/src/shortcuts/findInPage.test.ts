import { describe, expect, it } from "vitest";
import { fold, matchOffsets } from "./findInPage";

describe("findInPage", () => {
  it("folds case, accents and spaces, keeping every offset", () => {
    expect(fold("Äpfel Über Café")).toBe("apfel uber cafe");
    for (const text of ["İstanbul", "ẞtraße", "naïve 😀 Ünd", "ﬁ ǅ"]) expect(fold(text)).toHaveLength(text.length);
  });

  it("finds a text's matches, not overlapping", () => {
    expect(matchOffsets(fold("Apfel, apfel, ÄPFEL"), fold("äpfel"))).toEqual([0, 7, 14]);
    expect(matchOffsets("aaaa", "aa")).toEqual([0, 2]);
    expect(matchOffsets("abc", "")).toEqual([]);
    expect(matchOffsets("end\nstart", "dst")).toEqual([]);
  });
});
