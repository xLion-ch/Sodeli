import { describe, expect, it } from "vitest";
import { LANGUAGES, pickLanguage, TEXTS, type TextId } from "./texts";

const braces = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(([name]) => name).sort();

describe("the main process's texts", () => {
  it("keeps every text's values in every language", () => {
    for (const id of Object.keys(TEXTS.en) as TextId[]) {
      for (const language of LANGUAGES) {
        expect(braces(TEXTS[language][id]), `${language} ${id}`).toEqual(braces(TEXTS.en[id]));
      }
    }
  });

  it("marks at most one access key per text", () => {
    for (const language of LANGUAGES) {
      for (const text of Object.values(TEXTS[language]))
        expect(text.replaceAll("&&", "").split("&").length).toBeLessThan(3);
    }
  });

  it("writes Swiss German, without ß", () => {
    for (const text of Object.values(TEXTS.de)) expect(text).not.toContain("ß");
  });

  it("picks the system's first language it has", () => {
    expect(pickLanguage(["es-ES", "fr-CH"])).toBe("fr");
    expect(pickLanguage([])).toBe("en");
  });
});
