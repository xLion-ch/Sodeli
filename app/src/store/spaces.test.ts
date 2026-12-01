import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { deleteDatabase } from "./db";
import { createSpace, listSpaces, renameSpace, setSpaceIcon, SPACE_NAME_MAX } from "./spaces";
import { LocalStore } from "./store";

const NAME = "sodeli-spaces-test";
let store: LocalStore;

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

describe("spaces", () => {
  it("lists the personal space first, without a name until it's renamed, then the others by name", async () => {
    store = await LocalStore.openNamed(NAME);
    await store.updateSpaces([{ id: "mine", role: "owner", personal: true }]);
    const zoo = await createSpace(store, "  Zoo ");
    const attic = await createSpace(store, "Attic");

    expect((await listSpaces(store)).map(({ id, name }) => ({ id, name }))).toEqual([
      { id: "mine", name: null },
      { id: attic, name: "Attic" },
      { id: zoo, name: "Zoo" },
    ]);

    await renameSpace(store, "mine", "Home");
    expect((await listSpaces(store))[0]).toMatchObject({ id: "mine", name: "Home", personal: true });
  });

  it("renames by a change to the space's name record, which waits to be pushed", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await createSpace(store, "Work");
    await renameSpace(store, id, "x".repeat(SPACE_NAME_MAX + 10));

    expect((await store.get(id, id))?.fields.name).toBe("x".repeat(SPACE_NAME_MAX));
    expect(await store.pending()).toBe(2);
  });

  it("gives a space an icon, and takes it away", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await createSpace(store, "Work");
    expect((await listSpaces(store))[0]).toMatchObject({ name: "Work", icon: null });
    await setSpaceIcon(store, id, "icon:rocket:blue");
    expect((await listSpaces(store))[0]).toMatchObject({ name: "Work", icon: "icon:rocket:blue" });
    await setSpaceIcon(store, id, null);
    expect((await listSpaces(store))[0]).toMatchObject({ name: "Work", icon: null });
  });
});
