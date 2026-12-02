import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { deleteDatabase } from "./db";
import { favoriteKey, isFavorite, listFavorites, moveFavorite, setFavorite } from "./favorites";
import { createPage, renamePage, trashPage } from "./pages";
import { LocalStore } from "./store";

const NAME = "sodeli-favorites-test";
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
    { id: SHARED, role: "reader", personal: false },
  ]);
  return opened;
}

describe("favourites", () => {
  it("lists starred pages of every space, in the order starred, in the personal space", async () => {
    store = await openWithSpaces();
    const recipes = await createPage(store, SHARED, null);
    await renamePage(store, SHARED, recipes, "Recipes");
    const diary = await createPage(store, PERSONAL, null);
    await renamePage(store, PERSONAL, diary, "Diary");

    expect(await isFavorite(store, SHARED, recipes)).toBe(false);
    expect(await setFavorite(store, SHARED, recipes, true)).toBe(true);
    await setFavorite(store, PERSONAL, diary, true);
    expect(await isFavorite(store, SHARED, recipes)).toBe(true);
    expect((await listFavorites(store)).map((page) => page.title)).toEqual(["Recipes", "Diary"]);
    // Written to the personal space, even for a page of a space the account only reads.
    expect(await store.list(SHARED, "favorite")).toEqual([]);

    await setFavorite(store, SHARED, recipes, false);
    expect(await isFavorite(store, SHARED, recipes)).toBe(false);
    expect((await listFavorites(store)).map((page) => page.title)).toEqual(["Diary"]);
  });

  it("moves a favourite between two others, or to either end", async () => {
    store = await openWithSpaces();
    const keys: Record<string, string> = {};
    for (const title of ["A", "B", "C"]) {
      const page = await createPage(store, PERSONAL, null);
      await renamePage(store, PERSONAL, page, title);
      await setFavorite(store, PERSONAL, page, true);
      keys[title] = favoriteKey(PERSONAL, page);
    }
    const titles = async () => (await listFavorites(store)).map((page) => page.title);
    await moveFavorite(store, keys.C!, null, keys.A!);
    expect(await titles()).toEqual(["C", "A", "B"]);
    await moveFavorite(store, keys.C!, keys.A!, keys.B!);
    expect(await titles()).toEqual(["A", "C", "B"]);
    await moveFavorite(store, keys.A!, keys.B!, null);
    expect(await titles()).toEqual(["C", "B", "A"]);
  });

  it("lists a favourite's subpages as the sidebar's tree has them", async () => {
    store = await openWithSpaces();
    const parent = await createPage(store, PERSONAL, null);
    const child = await createPage(store, PERSONAL, parent);
    await renamePage(store, PERSONAL, child, "Child");
    await createPage(store, PERSONAL, child);
    await setFavorite(store, PERSONAL, parent, true);

    const [favorite] = await listFavorites(store);
    expect(favorite?.children.map((node) => node.title)).toEqual(["Child"]);
    expect(favorite?.children[0]?.children).toHaveLength(1);
    await trashPage(store, PERSONAL, child);
    expect((await listFavorites(store))[0]?.children).toEqual([]);
  });

  it("leaves out pages in the trash and of spaces gone", async () => {
    store = await openWithSpaces();
    const parent = await createPage(store, PERSONAL, null);
    const child = await createPage(store, PERSONAL, parent);
    const elsewhere = await createPage(store, SHARED, null);
    await setFavorite(store, PERSONAL, child, true);
    await setFavorite(store, SHARED, elsewhere, true);
    await trashPage(store, PERSONAL, parent);
    await store.forgetSpace(SHARED);
    expect(await listFavorites(store)).toEqual([]);
  });

  it("waits for the personal space", async () => {
    store = await LocalStore.openNamed(NAME);
    expect(await setFavorite(store, SHARED, "page", true)).toBe(false);
    expect(await listFavorites(store)).toEqual([]);
  });
});
