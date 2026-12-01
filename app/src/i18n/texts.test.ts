import { describe, expect, it } from "vitest";
import { LANGUAGES, pickLanguage, TEXTS, translate, type TextId } from "./texts";

const braces = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(([name]) => name).sort();

describe("texts", () => {
  it("keeps every text's values in every language", () => {
    for (const id of Object.keys(TEXTS.en) as TextId[]) {
      for (const language of LANGUAGES) {
        expect(braces(TEXTS[language][id]), `${language} ${id}`).toEqual(braces(TEXTS.en[id]));
      }
    }
  });

  it("writes Swiss German, without ß", () => {
    for (const text of Object.values(TEXTS.de)) expect(text).not.toContain("ß");
  });

  it("picks the first language it has, by the primary subtag", () => {
    expect(pickLanguage(["es-ES", "de-CH", "fr"])).toBe("de");
    expect(pickLanguage(["IT"])).toBe("it");
    expect(pickLanguage(["ja", "es"])).toBe("en");
    expect(pickLanguage([])).toBe("en");
  });

  it("fills in values by name", () => {
    expect(translate("de", "sync.waiting", { count: "3" })).toBe("3 Änderungen ausstehend");
  });
});
