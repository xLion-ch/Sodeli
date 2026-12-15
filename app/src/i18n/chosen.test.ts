import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "../store/memoryStorage";

async function start(stored: Record<string, string>) {
  vi.resetModules();
  const storage = memoryStorage();
  for (const [key, value] of Object.entries(stored)) storage.setItem(key, value);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("navigator", { languages: ["fr-CH", "en"] });
  return { ...(await import(".")), ...(await import("./chosen")) };
}

const SESSION = JSON.stringify({ token: "t", user: { id: 1 } });

afterEach(() => vi.unstubAllGlobals());

describe("the page's language", () => {
  it("is the logged-in account's choice", async () => {
    const { language } = await start({ "sodeli.session": SESSION, "sodeli.language.sodeli-1": "de" });
    expect(language).toBe("de");
  });

  it("is the browser's without a choice, a known one, or a login", async () => {
    expect((await start({ "sodeli.session": SESSION })).language).toBe("fr");
    expect((await start({ "sodeli.session": SESSION, "sodeli.language.sodeli-1": "xx" })).language).toBe("fr");
    expect((await start({ "sodeli.session": SESSION, "sodeli.language.sodeli-2": "de" })).language).toBe("fr");
    expect((await start({ "sodeli.language.sodeli-1": "de" })).language).toBe("fr");
  });

  it("is remembered for the next start, and forgotten again", async () => {
    const { chosenLanguage, rememberLanguage } = await start({ "sodeli.session": SESSION });
    rememberLanguage("sodeli-1", "it");
    expect(chosenLanguage()).toBe("it");
    rememberLanguage("sodeli-1", null);
    expect(chosenLanguage()).toBeNull();
  });
});
