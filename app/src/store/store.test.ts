import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteDatabase } from "./db";
import { LocalStore } from "./store";

const NAME = "sodeli-store-test";
let store: LocalStore;

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

describe("LocalStore", () => {
  it("writes records and reads them back, without any network", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await store.create("space", "block", { text: "Hello", position: "V" });
    await store.write("space", id, "block", { text: "Hello, world" });
    await store.create("space", "page", { title: "Other type" });

    expect((await store.get("space", id))?.fields).toEqual({ text: "Hello, world", position: "V" });
    expect((await store.list("space", "block")).map((record) => record.id)).toEqual([id]);
    expect(await store.list("elsewhere", "block")).toEqual([]);
  });

  it("queues every write in the outbox, stamped in order", async () => {
    store = await LocalStore.openNamed(NAME, () => 1000);
    const first = await store.write("space", "r", "block", { text: "a" });
    const second = await store.write("space", "r", "block", { text: "b" });

    expect(await store.pending()).toBe(2);
    expect(second.hlc > first.hlc).toBe(true);
    expect(first.id).not.toBe(second.id);
  });

  it("keeps its clock and node when opened again", async () => {
    store = await LocalStore.openNamed(NAME, () => 5000);
    const before = await store.write("space", "r", "block", { text: "a" });
    store.close();

    store = await LocalStore.openNamed(NAME, () => 1000);
    const after = await store.write("space", "r", "block", { text: "b" });

    expect(after.hlc > before.hlc).toBe(true);
    expect(after.hlc.slice(-16)).toBe(before.hlc.slice(-16));
    expect((await store.get("space", "r"))?.fields.text).toBe("b");
  });

  it("writes several records in one go, each a change of its own, and lists a page's records", async () => {
    store = await LocalStore.openNamed(NAME, () => 1000);
    const changes = await store.writeMany("space", [
      { record: "b1", type: "block", set: { page: "p", text: "One" } },
      { record: "b2", type: "block", set: { page: "p", text: "Two" } },
      { record: "b3", type: "block", set: { page: "other", text: "Elsewhere" } },
    ]);

    expect(changes.map((change) => change.record)).toEqual(["b1", "b2", "b3"]);
    expect(changes[1]!.hlc > changes[0]!.hlc).toBe(true);
    expect(await store.pending()).toBe(3);
    expect((await store.listOfPage("space", "p")).map((record) => record.id).sort()).toEqual(["b1", "b2"]);
  });

  it("tells its listeners of every write", async () => {
    store = await LocalStore.openNamed(NAME);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    await store.write("space", "r", "block", { text: "a" });
    unsubscribe();
    await store.write("space", "r", "block", { text: "b" });

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("creates a space offline, named by a record in it", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await store.createSpace("Family");

    expect(await store.spaces()).toEqual([{ id, cursor: null, role: "owner", personal: false, encrypted: false }]);
    expect((await store.get(id, id))?.fields).toEqual({ name: "Family" });
    expect((await store.get(id, id))?.type).toBe("space");
    expect(await store.pending()).toBe(1);
  });

  it("takes in the server's spaces, and keeps how far it pulled them", async () => {
    store = await LocalStore.openNamed(NAME);
    const local = await store.createSpace("Not pushed yet");
    await store.updateSpaces([{ id: "personal", role: "owner", personal: true }]);
    await transactCursor(store, "personal", 7);
    await store.updateSpaces([
      { id: "personal", role: "owner", personal: true },
      { id: "shared", role: "reader", personal: false },
    ]);

    const spaces = await store.spaces();
    expect(spaces[0]).toEqual({ id: "personal", cursor: 7, role: "owner", personal: true, encrypted: false });
    expect(spaces.slice(1)).toHaveLength(2);
    expect(spaces.slice(1)).toEqual(
      expect.arrayContaining([
        { id: local, cursor: null, role: "owner", personal: false, encrypted: false },
        { id: "shared", cursor: null, role: "reader", personal: false, encrypted: false },
      ]),
    );
  });
});

async function transactCursor(store: LocalStore, id: string, cursor: number): Promise<void> {
  const spaces = await store.spaces();
  const space = spaces.find((s) => s.id === id)!;
  await new Promise<void>((resolve) => {
    const transaction = store.db.transaction("spaces", "readwrite");
    transaction.objectStore("spaces").put({ ...space, cursor });
    transaction.oncomplete = () => resolve();
  });
}
