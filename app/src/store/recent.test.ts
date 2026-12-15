import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { changeAccountSettings, DEFAULT_SETTINGS, loadAccountSettings } from "./accountSettings";
import { loadBlocks, saveDocument } from "./blocks";
import { deleteDatabase } from "./db";
import { createPage, renamePage, trashPage } from "./pages";
import { recentPages } from "./recent";
import { LocalStore } from "./store";

const NAME = "sodeli-recent-test";
const PERSONAL = "personal-space-id-0000";
const SHARED = "shared-space-id-000000";
let store: LocalStore;

afterEach(async () => {
  store?.close();
  await deleteDatabase(NAME);
});

async function openWithSpaces(): Promise<LocalStore> {
  const opened = await LocalStore.openNamed(NAME);
  await opened.updateSpaces([
    { id: PERSONAL, role: "owner", personal: true },
    { id: SHARED, role: "editor", personal: false },
  ]);
  return opened;
}

describe("recent pages", () => {
  it("lists every space's pages by their last edit, to the page or its blocks, outside the trash", async () => {
    store = await openWithSpaces();
    const titled = async (space: string, title: string) => {
      const id = await createPage(store, space, null);
      await renamePage(store, space, id, title);
      return id;
    };
    const first = await titled(PERSONAL, "First");
    await titled(SHARED, "Second");
    const third = await titled(PERSONAL, "Third");
    await saveDocument(store, PERSONAL, first, await loadBlocks(store, PERSONAL, first), [
      { id: "b1", type: "paragraph", props: {}, content: [{ type: "text", text: "Hi", styles: {} }], children: [] },
    ]);

    const titles = async (count: number) => (await recentPages(store, count)).map(({ page }) => page.title);
    expect(await titles(5)).toEqual(["First", "Third", "Second"]);
    expect(await titles(2)).toEqual(["First", "Third"]);
    expect(await titles(0)).toEqual([]);
    expect((await recentPages(store, 1))[0]?.editedAt).toBeGreaterThan(Date.now() - 60_000);

    await trashPage(store, PERSONAL, third);
    expect(await titles(5)).toEqual(["First", "Second"]);
  });
});

describe("account settings", () => {
  it("keeps them in the personal space, with defaults until set", async () => {
    store = await LocalStore.openNamed(NAME);
    expect(await loadAccountSettings(store)).toEqual(DEFAULT_SETTINGS);
    expect(await changeAccountSettings(store, { recentPages: 2 })).toBe(false);

    await store.updateSpaces([{ id: PERSONAL, role: "owner", personal: true }]);
    expect(await changeAccountSettings(store, { recentPages: 2 })).toBe(true);
    await changeAccountSettings(store, { hideCompletedTasks: true });
    expect(await loadAccountSettings(store)).toEqual({
      appLanguage: null,
      recentPages: 2,
      hideCompletedTasks: true,
      emailReminders: false,
      replacementsOff: [],
      ownReplacements: [],
    });
    expect((await store.get(PERSONAL, "settings"))?.type).toBe("settings");

    await changeAccountSettings(store, { recentPages: 99 });
    expect((await loadAccountSettings(store)).recentPages).toBe(5);

    // Replacements while typing: what isn't one is left out.
    await store.write(PERSONAL, "settings", "settings", {
      replacementsOff: ["arrowRight", 3],
      ownReplacements: [{ from: "kr", to: "Kind regards" }, { from: 1 }, "x"],
    });
    expect(await loadAccountSettings(store)).toMatchObject({
      replacementsOff: ["arrowRight"],
      ownReplacements: [{ from: "kr", to: "Kind regards" }],
    });
  });
});
