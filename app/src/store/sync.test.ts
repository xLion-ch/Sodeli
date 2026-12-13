import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteDatabase } from "./db";
import { FakeServer } from "./fakeServer";
import { addFile, fileUrl, localFile } from "./files";
import { LocalStore } from "./store";
import { jsonKeys, pull, push, PUSH_KEYS, PUSH_LIMIT } from "./sync";
import { Syncer } from "./syncer";

const NAME = "sodeli-sync-test";
let store: LocalStore;
let server: FakeServer;

beforeEach(async () => {
  store = await LocalStore.openNamed(NAME);
  server = new FakeServer();
});

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

describe("push", () => {
  it("pushes the outbox oldest first, a space at a time, and empties it", async () => {
    const a1 = await store.write("a", "r1", "block", { text: "1" });
    const b1 = await store.write("b", "r2", "block", { text: "2" });
    const a2 = await store.write("a", "r1", "block", { text: "3" });

    expect(await push(store, server)).toEqual({ pushed: 3, refused: false });

    expect(server.ids("a")).toEqual([a1.id, a2.id]);
    expect(server.ids("b")).toEqual([b1.id]);
    expect(await store.pending()).toBe(0);
  });

  it("keeps the changes when the server can't be reached", async () => {
    await store.write("a", "r1", "block", { text: "1" });
    server.offline = true;

    await expect(push(store, server)).rejects.toThrow();

    expect(await store.pending()).toBe(1);
    expect(server.log).toEqual([]);
  });

  it("sends a change again when the answer got lost, and the server keeps it once", async () => {
    const change = await store.write("a", "r1", "block", { text: "1" });
    server.loseNextAnswer = true;

    await expect(push(store, server)).rejects.toThrow();
    expect(await store.pending()).toBe(1);
    await push(store, server);

    expect(server.pushes).toBe(2);
    expect(server.ids("a")).toEqual([change.id]);
    expect(await store.pending()).toBe(0);
  });

  it("stamps changes again that it made while its clock was days ahead, which the server refuses", async () => {
    const ahead = await LocalStore.openNamed(`${NAME}-ahead`, () => server.time + 3 * 24 * 60 * 60 * 1000);
    try {
      const change = await ahead.write("a", "r1", "block", { text: "1" });

      expect(await push(ahead, server)).toEqual({ pushed: 1, refused: false });

      const stored = server.log[0]!.change;
      expect(stored.id).toBe(change.id);
      expect(stored.hlc).not.toBe(change.hlc);
      expect(Number(stored.hlc.slice(0, 15))).toBeLessThanOrEqual(server.time + 1000);
      expect((await ahead.get("a", "r1"))?.stamps.text).toBe(stored.hlc);
      expect(await ahead.pending()).toBe(0);
    } finally {
      ahead.close();
      await deleteDatabase(`${NAME}-ahead`);
    }
  });

  it("pushes a long outbox in several requests, in order", async () => {
    const ids: string[] = [];
    for (let i = 0; i < PUSH_LIMIT + 3; i++) ids.push((await store.write("a", `r${i}`, "block", { n: i })).id);

    await push(store, server);

    expect(server.pushes).toBeGreaterThanOrEqual(Math.ceil(ids.length / PUSH_LIMIT));
    expect(server.ids("a")).toEqual(ids);
  });

  it("keeps each push within PUSH_KEYS JSON keys, in order", async () => {
    const ids: string[] = [];
    const set = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}`, i]));
    for (let i = 0; i < 100; i++) ids.push((await store.write("a", `r${i}`, "block", set)).id);
    const sizes: number[] = [];
    const original = server.push.bind(server);
    server.push = (space, changes) => {
      sizes.push(jsonKeys({ changes }));
      return original(space, changes);
    };

    await push(store, server);

    expect(sizes.length).toBeGreaterThan(1);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(PUSH_KEYS);
    expect(server.ids("a")).toEqual(ids);
  });

  it("pushes a change beyond PUSH_KEYS on its own", async () => {
    const set = Object.fromEntries(Array.from({ length: 2 }, (_, i) => [`f${i}`, Array(PUSH_KEYS).fill(0)]));
    const big = await store.write("a", "r1", "block", set);
    const small = await store.write("a", "r2", "block", { text: "1" });

    await push(store, server);

    expect(server.pushes).toBe(2);
    expect(server.ids("a")).toEqual([big.id, small.id]);
  });

  it("corrects the clock by the server's", async () => {
    server.time = Date.now() + 3_600_000;
    await store.write("a", "r1", "block", { text: "1" });
    await push(store, server);

    const later = await store.write("a", "r1", "block", { text: "2" });

    expect(Number(later.hlc.slice(0, 15))).toBeGreaterThanOrEqual(server.time - 1000);
  });
});

describe("Syncer", () => {
  it("pushes shortly after a write, and retries until the server takes it", async () => {
    const syncer = new Syncer(store, server, { delay: 5, retryFirst: 20 });
    server.offline = true;
    syncer.start();
    await store.write("a", "r1", "block", { text: "1" });
    await waitFor(() => server.offline === true && server.pushes === 0);

    server.offline = false;
    await waitFor(async () => (await store.pending()) === 0);
    syncer.stop();

    expect(server.log).toHaveLength(1);
  });
});

describe("Syncer and images", () => {
  it("fetches the images other devices' pages hold, and again later those not uploaded yet", async () => {
    const id = "AbCdEfGhIjKlMnOpQrStUv";
    server.push("personal", [
      {
        id: "c1c1c1c1c1c1c1c1c1c1c1",
        record: "b1",
        type: "block",
        set: { page: "p", position: "V", kind: "image", props: { url: fileUrl(id) } },
        hlc: "000000000000001-0000-0000000000000001",
      },
    ]);
    const syncer = new Syncer(store, server, { delay: 5, retryFirst: 20 });
    syncer.start();
    await waitFor(() => syncer.status().kind === "synced" && server.pulls > 0);
    expect(await localFile(store, "personal", id)).toBeUndefined();

    // Uploaded only now: the next sync, with no changes to pull, fetches it.
    server.files.set(`personal/${id}`, { name: "a.png", type: "image/png", blob: new Blob(["png"]) });
    await syncer.sync();
    await waitFor(async () => (await localFile(store, "personal", id)) !== undefined);
    syncer.stop();

    expect((await localFile(store, "personal", id))?.type).toBe("image/png");
  });
});

async function waitFor(condition: () => boolean | Promise<boolean>, timeout = 2000): Promise<void> {
  const start = Date.now();
  while (!(await condition())) {
    if (Date.now() - start > timeout) throw new Error("Timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("Syncer's status", () => {
  it("says offline while the server can't be reached, then synced", async () => {
    const syncer = new Syncer(store, server, { delay: 5, retryFirst: 20 });
    server.offline = true;
    syncer.start();
    await store.write("personal", "r1", "block", { text: "1" });
    await waitFor(() => syncer.status().kind === "offline");
    expect(syncer.status().pending).toBe(1);

    server.offline = false;
    await waitFor(() => syncer.status().kind === "synced");
    syncer.stop();

    expect(syncer.status()).toMatchObject({ kind: "synced", pending: 0 });
    expect(syncer.status().lastSynced).not.toBeNull();
  });

  it("says there's no room while files wait for it, and synced once they're uploaded", async () => {
    server.room = 0;
    const syncer = new Syncer(store, server, { delay: 5, retryFirst: 20 });
    syncer.start();
    await addFile(store, "personal", new Blob(["file"]), "a.txt");
    await waitFor(() => syncer.status().kind === "full");
    expect(syncer.status()).toMatchObject({ noRoom: 1, pending: 1 });

    server.room = 100;
    await syncer.sync();
    await waitFor(() => syncer.status().kind === "synced");
    syncer.stop();
  });

  it("takes back a reader's changes, and starts the space over from the server's records", async () => {
    server.members.set("shared", { id: "shared", role: "owner", personal: false });
    const kept = await store.write("shared", "r1", "block", { text: "theirs" });
    await push(store, server);
    server.members.set("shared", { id: "shared", role: "reader", personal: false });
    await store.write("shared", "r1", "block", { text: "mine" });
    await store.write("shared", "r2", "block", { text: "new" });
    await store.write("personal", "p1", "block", { text: "elsewhere" });
    const syncer = new Syncer(store, server, { delay: 5, retryFirst: 1000 });
    syncer.start();
    await waitFor(() => syncer.status().kind === "synced" && server.ids("personal").length === 1);
    syncer.stop();

    expect(server.ids("shared")).toEqual([kept.id]);
    expect((await store.get("shared", "r1"))?.fields.text).toBe("theirs");
    expect(await store.get("shared", "r2")).toBeUndefined();
    expect(await store.pending()).toBe(0);
  });

  it("takes back only an editor's renaming of the space, keeping the other changes", async () => {
    server.members.set("shared", { id: "shared", role: "owner", personal: false });
    await store.write("shared", "shared", "space", { name: "Family" });
    await push(store, server);
    server.members.set("shared", { id: "shared", role: "editor", personal: false });
    await store.write("shared", "shared", "space", { name: "Mine" });
    const edit = await store.write("shared", "r1", "block", { text: "an edit" });

    expect(await push(store, server)).toEqual({ pushed: 1, refused: true });
    await pull(store, server);

    expect(server.ids("shared").at(-1)).toBe(edit.id);
    expect((await store.get("shared", "shared"))?.fields.name).toBe("Family");
    expect((await store.get("shared", "r1"))?.fields.text).toBe("an edit");
  });

  it("takes back an editor's change to the space's record named as another type", async () => {
    server.members.set("shared", { id: "shared", role: "owner", personal: false });
    await store.write("shared", "shared", "space", { name: "Family" });
    await push(store, server);
    server.members.set("shared", { id: "shared", role: "editor", personal: false });
    await store.write("shared", "shared", "page", { name: "Mine" });

    expect(await push(store, server)).toEqual({ pushed: 0, refused: true });
    expect(await store.pending()).toBe(0);
  });

  it("keeps the changes still waiting when a space starts over", async () => {
    server.members.set("shared", { id: "shared", role: "editor", personal: false });
    await store.write("shared", "shared", "space", { name: "Mine" });
    server.offline = true;
    await store.write("shared", "r1", "block", { text: "waiting" });
    await store.refuse("shared", (entry) => entry.type === "space");
    expect(await store.get("shared", "r1")).toBeUndefined();

    server.offline = false;
    server.members.set("shared", { id: "shared", role: "editor", personal: false });
    await pull(store, server);

    expect((await store.get("shared", "r1"))?.fields.text).toBe("waiting");
    expect(await store.pending()).toBe(1);
  });
});

describe("a space left, or taken away", () => {
  it("is forgotten as the server stops listing it, with everything of it on this device", async () => {
    server.members.set("shared", { id: "shared", role: "editor", personal: false });
    await store.write("shared", "r1", "block", { text: "1" });
    await push(store, server);
    await pull(store, server);
    await addFile(store, "shared", new Blob(["file"]), "a.txt");
    await store.write("shared", "r2", "block", { text: "not pushed" });
    const kept = await store.createSpace("Made here, not pushed yet");

    server.remove("shared");
    await pull(store, server);

    expect((await store.spaces()).map((space) => space.id).sort()).toEqual([kept, "personal"].sort());
    expect(await store.get("shared", "r1")).toBeUndefined();
    expect(await store.pending("shared")).toBe(0);
    expect(await store.pending(kept)).toBe(1);
  });

  it("is forgotten when the server refuses a push to it", async () => {
    server.members.set("shared", { id: "shared", role: "editor", personal: false });
    await store.write("shared", "r1", "block", { text: "1" });
    await push(store, server);
    await pull(store, server);
    server.remove("shared");
    await store.write("shared", "r1", "block", { text: "2" });
    await store.write("personal", "p1", "block", { text: "mine" });

    expect(await push(store, server)).toEqual({ pushed: 1, refused: true });
    expect(await store.get("shared", "r1")).toBeUndefined();
    expect((await store.spaces()).map((space) => space.id)).toEqual(["personal"]);
  });
});

describe("pull", () => {
  it("doesn't let a stamp from far ahead stop this device's changes", async () => {
    await store.write("a", "r1", "block", { text: "1" });
    await push(store, server);
    // What an older server let through: the last possible stamp, which no change could come after.
    server.log.push({
      seq: server.log.length + 1,
      space: "a",
      change: {
        id: "x".repeat(22),
        record: "r1",
        type: "block",
        set: { text: "pinned" },
        hlc: `999999999999999-zzzz-${"f".repeat(16)}`,
      },
    });
    await pull(store, server);

    const mine = await store.write("a", "r2", "block", { text: "2" });

    expect(Number(mine.hlc.slice(0, 15))).toBeLessThan(server.time + 60_000);
    expect(await push(store, server)).toEqual({ pushed: 1, refused: false });
  });

  const OTHER = "sodeli-sync-test-other";

  it("brings another device's changes, and only new ones after that", async () => {
    const other = await LocalStore.openNamed(OTHER);
    try {
      const id = await other.create("personal", "block", { text: "From the other device" });
      await push(other, server);

      expect(await pull(store, server)).toBe(1);
      expect((await store.get("personal", id))?.fields.text).toBe("From the other device");
      expect((await store.spaces())[0]?.cursor).toBe(1);
      expect(await pull(store, server)).toBe(0);

      await other.write("personal", id, "block", { text: "Edited" });
      await push(other, server);

      expect(await pull(store, server)).toBe(1);
      expect((await store.get("personal", id))?.fields.text).toBe("Edited");
    } finally {
      other.close();
      await deleteDatabase(OTHER);
    }
  });

  it("pulls page by page", async () => {
    server.pageSize = 2;
    await pull(store, server);
    for (let i = 0; i < 5; i++) await store.write("personal", `r${i}`, "block", { n: i });
    await push(store, server);
    const other = await LocalStore.openNamed(OTHER);
    try {
      await pull(other, server);
      for (let i = 0; i < 5; i++) await other.write("personal", `r${i}`, "block", { n: i * 10 });
      await push(other, server);
      server.pulls = 0;

      // Its own five come back too, and change nothing.
      expect(await pull(store, server)).toBe(10);
      expect(server.pulls).toBe(5);
      expect((await store.list("personal", "block")).map((r) => r.fields.n)).toEqual([0, 10, 20, 30, 40]);
    } finally {
      other.close();
      await deleteDatabase(OTHER);
    }
  });

  it("starts a new device from the records as they are, not from every change they had", async () => {
    server.pageSize = 2;
    for (let i = 0; i < 10; i++) await store.write("personal", "r1", "block", { text: `version ${i}` });
    for (let i = 2; i <= 4; i++) await store.write("personal", `r${i}`, "block", { text: "x" });
    await push(store, server);
    const fresh = await LocalStore.openNamed(OTHER);
    try {
      expect(await pull(fresh, server)).toBe(4);
      expect(server.recordPulls).toBe(2);
      expect((await fresh.get("personal", "r1"))?.fields.text).toBe("version 9");
      expect((await fresh.spaces())[0]?.cursor).toBe(13);

      await store.write("personal", "r1", "block", { text: "version 10" });
      await push(store, server);
      expect(await pull(fresh, server)).toBe(1);
      expect(server.recordPulls).toBe(2);
      expect((await fresh.get("personal", "r1"))?.fields.text).toBe("version 10");
    } finally {
      fresh.close();
      await deleteDatabase(OTHER);
    }
  });

  it("starts over from the records when the server deleted the changes it would pull", async () => {
    await store.write("personal", "r1", "block", { text: "one" });
    await push(store, server);
    await pull(store, server);
    const other = await LocalStore.openNamed(OTHER);
    try {
      await pull(other, server);
      await other.write("personal", "r1", "block", { text: "two" });
      await push(other, server);
      await server.compactSpace("personal");
      server.recordPulls = 0;

      await pull(store, server);
      expect(server.recordPulls).toBe(1);
      expect((await store.get("personal", "r1"))?.fields.text).toBe("two");
      expect((await store.spaces())[0]?.cursor).toBe(2);
    } finally {
      other.close();
      await deleteDatabase(OTHER);
    }
  });

  it("starts an empty space once, then only pulls its changes", async () => {
    await pull(store, server);
    await pull(store, server);

    expect(server.recordPulls).toBe(1);
    expect((await store.spaces())[0]?.cursor).toBe(0);
  });

  it("takes in new spaces, and skips one made here and not pushed yet", async () => {
    server.members.set("shared", { id: "shared", role: "editor", personal: false });
    const local = await store.createSpace("Mine");

    await pull(store, server);

    expect((await store.spaces()).map((space) => space.id).sort()).toEqual([local, "personal", "shared"].sort());
  });

  it("lets a change made after a pull win over what it pulled, however late this device's clock is", async () => {
    const other = await LocalStore.openNamed(OTHER, () => Date.now() + 3_600_000);
    try {
      await other.write("personal", "r", "block", { text: "theirs, from the future" });
      await push(other, server);
      await pull(store, server);

      await store.write("personal", "r", "block", { text: "mine, later" });

      expect((await store.get("personal", "r"))?.fields.text).toBe("mine, later");
    } finally {
      other.close();
      await deleteDatabase(OTHER);
    }
  });
});

describe("jsonKeys", () => {
  it("counts objects' keys and arrays' items, all the way down", () => {
    expect(jsonKeys("text")).toBe(0);
    expect(jsonKeys({ a: 1, b: null })).toBe(2);
    expect(jsonKeys({ a: [1, { b: 2, c: [] }] })).toBe(5);
  });
});
