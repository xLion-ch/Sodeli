import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteDatabase } from "./db";
import { FakeServer } from "./fakeServer";
import { compare } from "./position";
import { LocalStore } from "./store";
import { pull, push } from "./sync";

/**
 * The sync's hard cases, end to end on two devices and a server: edits to the same page made offline on both, a push
 * cut off halfway, a push sent twice at once, and a device that was away for weeks. Whatever happens, every device
 * ends with the same records, and nothing pushed is lost or stored twice.
 */

const DAY = 24 * 3600_000;
const SPACE = "personal";
let server: FakeServer;
let clock: { a: number; b: number };
let a: LocalStore;
let b: LocalStore;

beforeEach(async () => {
  server = new FakeServer(SPACE);
  clock = { a: Date.now(), b: Date.now() };
  a = await LocalStore.openNamed("sodeli-device-a", () => clock.a);
  b = await LocalStore.openNamed("sodeli-device-b", () => clock.b);
});

afterEach(async () => {
  a.close();
  b.close();
  await deleteDatabase("sodeli-device-a");
  await deleteDatabase("sodeli-device-b");
});

/** Both devices come online: push, then pull, until neither has anything new. */
async function syncBoth(): Promise<void> {
  for (const device of [a, b, a]) {
    await push(device, server);
    await pull(device, server);
  }
}

/** A device's records, comparable across devices. */
async function snapshot(store: LocalStore, type = "block") {
  return (await store.list(SPACE, type)).map(({ id, fields, stamps }) => ({ id, fields, stamps }));
}

async function order(store: LocalStore, page: string): Promise<string[]> {
  return (await store.list(SPACE, "block"))
    .filter((record) => record.fields.page === page && record.fields.deleted !== true)
    .map((record) => ({ id: record.id, position: record.fields.position as string, text: record.fields.text }))
    .sort(compare)
    .map((block) => String(block.text));
}

describe("two devices editing the same page offline", () => {
  it("keeps every edit to different fields, and the latest of the same field, the same on both", async () => {
    await a.write(SPACE, "page", "page", { title: "Plans" });
    await a.write(SPACE, "b1", "block", { page: "page", position: "V", text: "Buy milk" });
    await a.write(SPACE, "b2", "block", { page: "page", position: "k", text: "Call Anna" });
    await syncBoth();

    // Offline on both: A edits b1's text and the title; B edits b1's text later, moves b2, and deletes nothing.
    clock.a += 1000;
    await a.write(SPACE, "b1", "block", { text: "Buy oat milk" });
    await a.write(SPACE, "page", "page", { title: "Weekend plans" });
    clock.b += 2000;
    await b.write(SPACE, "b1", "block", { text: "Buy milk and bread" });
    await b.write(SPACE, "b2", "block", { position: "F" });
    await syncBoth();

    expect(await snapshot(a)).toEqual(await snapshot(b));
    expect(await snapshot(a, "page")).toEqual(await snapshot(b, "page"));
    expect((await a.get(SPACE, "page"))?.fields.title).toBe("Weekend plans");
    expect(await order(a, "page")).toEqual(["Call Anna", "Buy milk and bread"]);
  });

  it("keeps blocks both inserted at the same place, in the same order on both", async () => {
    await a.write(SPACE, "first", "block", { page: "page", position: "V", text: "First" });
    await syncBoth();

    // Both insert after "First", and pick the same position.
    await a.write(SPACE, "from-a", "block", { page: "page", position: "k", text: "From A" });
    await b.write(SPACE, "from-b", "block", { page: "page", position: "k", text: "From B" });
    await syncBoth();

    expect(await order(a, "page")).toEqual(["First", "From A", "From B"]);
    expect(await order(b, "page")).toEqual(await order(a, "page"));
  });

  it("lets an edit and a delete of the same block both stand, so the trash can bring back the edit", async () => {
    await a.write(SPACE, "b1", "block", { page: "page", position: "V", text: "Draft" });
    await syncBoth();

    await a.write(SPACE, "b1", "block", { deleted: true });
    clock.b += 1000;
    await b.write(SPACE, "b1", "block", { text: "Draft, edited" });
    await syncBoth();

    expect(await snapshot(a)).toEqual(await snapshot(b));
    expect((await a.get(SPACE, "b1"))?.fields).toMatchObject({ deleted: true, text: "Draft, edited" });
  });
});

describe("a push cut off halfway", () => {
  it("sends the rest later, and the server has every change once, in order", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 700; i++) ids.push((await a.write(SPACE, `r${i}`, "block", { n: i })).id);
    // The first request goes through; the connection drops before the second.
    const original = server.push.bind(server);
    let requests = 0;
    let first = 0;
    server.push = (space, changes) => {
      if (++requests === 2) return Promise.reject(new Error("dropped"));
      first = changes.length;
      return original(space, changes);
    };

    await expect(push(a, server)).rejects.toThrow("dropped");
    expect(await a.pending()).toBe(700 - first);

    await push(a, server);
    expect(server.ids(SPACE)).toEqual(ids);
    await pull(b, server);
    expect(await b.list(SPACE, "block")).toHaveLength(700);
  });

  it("sends a push again whose answer got lost, and the server stores it once", async () => {
    const change = await a.write(SPACE, "r", "block", { text: "once" });
    server.loseNextAnswer = true;

    await expect(push(a, server)).rejects.toThrow();
    await push(a, server);

    expect(server.ids(SPACE)).toEqual([change.id]);
  });
});

describe("a duplicate push", () => {
  it("is stored once, even when two tabs push the same outbox at the same time", async () => {
    const tab = await LocalStore.openNamed("sodeli-device-a");
    try {
      for (let i = 0; i < 20; i++) await a.write(SPACE, `r${i}`, "block", { n: i });

      await Promise.all([push(a, server), push(tab, server)]);

      expect(server.log).toHaveLength(20);
      expect(new Set(server.ids(SPACE)).size).toBe(20);
      expect(await a.pending()).toBe(0);
    } finally {
      tab.close();
    }
  });
});

describe("a device offline for weeks", () => {
  it("catches up page by page, and its old edits lose only where others edited later", async () => {
    server.pageSize = 50;
    await a.write(SPACE, "note", "page", { title: "Notes", icon: "📝" });
    await syncBoth();

    // B goes offline and edits the title and the icon.
    clock.b += DAY;
    await b.write(SPACE, "note", "page", { title: "Notes (B, offline)", icon: "📓" });
    // Weeks pass, for the server too. A renames the page, and writes much else.
    clock.a += 21 * DAY;
    server.time = clock.a;
    await a.write(SPACE, "note", "page", { title: "Notes (A, weeks later)" });
    for (let i = 0; i < 300; i++) await a.write(SPACE, `b${i}`, "block", { page: "note", n: i });
    await push(a, server);

    // B comes back.
    await push(b, server);
    await pull(b, server);
    await pull(a, server);

    expect((await b.get(SPACE, "note"))?.fields).toEqual({ title: "Notes (A, weeks later)", icon: "📓" });
    expect(await snapshot(b, "page")).toEqual(await snapshot(a, "page"));
    expect(await b.list(SPACE, "block")).toHaveLength(300);
  });

  it("whose clock is weeks behind still wins with an edit made after catching up", async () => {
    clock.b -= 30 * DAY;
    await a.write(SPACE, "note", "page", { title: "From A, today" });
    await push(a, server);
    await pull(b, server);

    await b.write(SPACE, "note", "page", { title: "From B, after reading A's" });
    await syncBoth();

    expect((await a.get(SPACE, "note"))?.fields.title).toBe("From B, after reading A's");
    expect(await snapshot(a, "page")).toEqual(await snapshot(b, "page"));
  });
});
