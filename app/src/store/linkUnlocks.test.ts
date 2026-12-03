import { describe, expect, it } from "vitest";
import { forgetUnlock, savedUnlock, saveUnlock } from "./linkUnlocks";
import { memoryStorage } from "./memoryStorage";

const TOKEN = "abcdefgh" + "x".repeat(35);

describe("link unlocks", () => {
  it("keeps an unlock until it ends", () => {
    const storage = memoryStorage();
    expect(savedUnlock(TOKEN, storage)).toBeNull();

    saveUnlock(TOKEN, "the-unlock", "2026-12-31T00:00:00Z", storage);

    expect(savedUnlock(TOKEN, storage, Date.parse("2026-12-30T23:59:59Z"))).toBe("the-unlock");
    // Not the whole token, only enough to tell links apart.
    expect(Object.keys(storage).join()).not.toContain(TOKEN);
    expect(savedUnlock(TOKEN, storage, Date.parse("2026-12-31T00:00:00Z"))).toBeNull();
    expect(storage.length).toBe(0);
  });

  it("forgets one the server refused, and one saved wrong", () => {
    const storage = memoryStorage();
    saveUnlock(TOKEN, "the-unlock", "2099-01-01T00:00:00Z", storage);
    forgetUnlock(TOKEN, storage);
    expect(savedUnlock(TOKEN, storage)).toBeNull();

    storage.setItem("sodeli.linkUnlock.abcdefgh", "{not json");
    expect(savedUnlock(TOKEN, storage)).toBeNull();
    expect(storage.length).toBe(0);
  });
});
