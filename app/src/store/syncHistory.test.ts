import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteDatabase, SYNC_LOG_LIMIT } from "./db";
import { FakeServer } from "./fakeServer";
import { LocalStore } from "./store";
import { pull, push } from "./sync";
import { syncHistory } from "./syncHistory";

const NAME = "sodeli-sync-history-test";
const OTHER = "sodeli-sync-history-test-other";
let store: LocalStore;
let other: LocalStore;
let server: FakeServer;

beforeEach(async () => {
  store = await LocalStore.openNamed(NAME);
  other = await LocalStore.openNamed(OTHER);
  server = new FakeServer();
});

afterEach(async () => {
  store.close();
  other.close();
  await deleteDatabase(NAME);
  await deleteDatabase(OTHER);
});

describe("sync history", () => {
  it("keeps the changes sent once the server has them, with their fields but not their values", async () => {
    const page = await store.create("personal", "page", { title: "Notes" });
    await store.create("personal", "block", { page, text: "Secret" });

    expect(await store.syncLog()).toEqual([]);
    await push(store, server);

    const log = await store.syncLog();
    expect(log.map((entry) => [entry.direction, entry.type])).toEqual([
      ["sent", "block"],
      ["sent", "page"],
    ]);
    expect(log[0]!.fields).toContain("text");
    expect(JSON.stringify(log)).not.toContain("Secret");
  });

  it("keeps the changes received from other devices, but not this device's own coming back", async () => {
    await store.create("personal", "block", { text: "Mine" });
    await push(store, server);
    await pull(store, server);
    const id = await other.create("personal", "block", { text: "Theirs" });
    await push(other, server);
    await pull(store, server);
    await other.write("personal", id, "block", { text: "Edited" });
    await push(other, server);

    await pull(store, server);

    const log = await store.syncLog();
    expect(log.map((entry) => [entry.direction, entry.record])).toEqual([
      ["received", id],
      ["received", id],
      ["sent", expect.any(String)],
    ]);
  });

  it("keeps only the latest changes", async () => {
    for (let i = 0; i < SYNC_LOG_LIMIT + 5; i++) await store.write("personal", `r${i}`, "block", { text: String(i) });
    await push(store, server);

    const log = await store.syncLog();
    expect(log).toHaveLength(SYNC_LOG_LIMIT);
    expect(log[0]!.record).toBe(`r${SYNC_LOG_LIMIT + 4}`);
    expect(log.at(-1)!.record).toBe("r5");
  });

  it("names each change's page, and forgets a space's changes with it", async () => {
    const page = await store.create("shared", "page", { title: "Plans" });
    await store.create("shared", "block", { page, text: "Step one" });
    await push(store, server);

    expect((await syncHistory(store)).map((entry) => entry.page?.title)).toEqual(["Plans", "Plans"]);

    await store.forgetSpace("shared");
    expect(await store.syncLog()).toEqual([]);
  });
});
