import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteDatabase, transact } from "../store/db";
import { FakeServer } from "../store/fakeServer";
import { addFile, fileUrl, localFile } from "../store/files";
import { LocalStore } from "../store/store";
import { fetchImages, lockedSpaces, pull, push, pushFiles, pushVersions } from "../store/sync";
import { makeVersion } from "../store/versions";
import { deriveKeys, isSealed, makeCheck, newSalt } from "./cipher";
import { isSealedSnapshot } from "./files";
import { generateKey } from "./key";
import { forgetKey, keepKey, loadKeys, readKey, takeKey } from "./keyStore";
import { loadRewrites, type RewriteContext, runRewrites, shareStrayPages, startRewrite, strayPages } from "./rewrite";

/**
 * Encryption end to end against the fake server: what leaves a device is sealed, what arrives is
 * opened, a device without the key waits, and rewrites turn it all on, share a page, and turn it off.
 */
const A = "sodeli-encryption-a";
const B = "sodeli-encryption-b";
let a: LocalStore;
let b: LocalStore;
let server: FakeServer;

beforeEach(async () => {
  a = await LocalStore.openNamed(A);
  b = await LocalStore.openNamed(B);
  server = new FakeServer("personal");
});

afterEach(async () => {
  a.close();
  b.close();
  await deleteDatabase(A);
  await deleteDatabase(B);
});

const sync = async (store: LocalStore) => {
  await push(store, server);
  await pushFiles(store, server);
  await pushVersions(store, server);
  await pull(store, server);
};

const context = (store: LocalStore): RewriteContext => ({ store, server, sync: () => sync(store) });

/** Turns encryption on from device `a`, as the settings do: a new key, the server's start, then the rewrite. */
async function turnOn(): Promise<string> {
  const key = generateKey();
  const salt = newSalt();
  const keys = await deriveKeys(key, salt);
  const check = await makeCheck(keys);
  server.startEncryption(salt, check);
  await keepKey(a, key, salt, check, keys);
  await startRewrite(context(a), { kind: "enable" });
  return key;
}

/** Every value the server holds for the personal space, as JSON. */
function serverText(): string {
  return JSON.stringify([...server.log.filter((entry) => entry.space === "personal"), ...server.versions.values()]);
}

describe("encryption", () => {
  it("rewrites everything sealed, keeps nothing in plaintext on the server, and opens it on another device", async () => {
    await a.write("personal", "page1", "page", { title: "Secret plans", parent: null, position: "V" });
    await a.write("personal", "block1", "block", {
      page: "page1",
      parent: null,
      position: "V",
      kind: "checkListItem",
      props: { checked: false },
      content: [{ type: "text", text: "Buy a boat", styles: {} }],
      remindAt: 1_000,
    });
    await makeVersion(a, "personal", "page1");
    await sync(a);
    expect(serverText()).toContain("Secret plans");

    const key = await turnOn();

    expect(server.encryption.state).toBe("on");
    expect(await loadRewrites(a)).toEqual([]);
    // Compacted: only the records remain, sealed.
    expect(server.log).toEqual([]);
    const records = await server.records("personal", null);
    const text = JSON.stringify([records, [...server.versions.values()]]);
    expect(text).not.toContain("Secret plans");
    expect(text).not.toContain("Buy a boat");
    expect(text).not.toContain("checkListItem");
    const block = records.records.find((record) => record.id === "block1")!;
    expect(block.fields).toMatchObject({ page: "page1", task: true, checked: false, remindAt: 1_000 });
    expect(isSealed(block.fields.content)).toBe(true);
    expect(isSealed(block.fields.remindText)).toBe(true);
    expect([...server.versions.values()].every((version) => isSealedSnapshot(version.snapshot))).toBe(true);

    // Another device waits for the key: nothing of the space is pulled, and its own changes wait.
    await pull(b, server);
    expect(await b.get("personal", "page1")).toBeUndefined();
    expect(await lockedSpaces(b)).toEqual(["personal"]);
    await b.write("personal", "page2", "page", { title: "Typed before the key", parent: null });
    expect(await push(b, server)).toMatchObject({ pushed: 0, locked: 1 });

    expect(await takeKey(b, generateKey(), server.encryption.salt!, server.encryption.check!)).toBe(false);
    expect(await takeKey(b, key, server.encryption.salt!, server.encryption.check!)).toBe(true);
    await sync(b);
    expect((await b.get("personal", "page1"))?.fields.title).toBe("Secret plans");
    expect((await b.get("personal", "block1"))?.fields.content).toEqual([
      { type: "text", text: "Buy a boat", styles: {} },
    ]);
    expect(serverText()).not.toContain("Typed before the key");
    await sync(a);
    expect((await a.get("personal", "page2"))?.fields.title).toBe("Typed before the key");
  });

  it("refuses plaintext from a device that doesn't know yet, which then seals it", async () => {
    await sync(a);
    await sync(b);
    const key = await turnOn();
    // b still thinks the space isn't encrypted, but has the key: the server's refusal tells it.
    await takeKey(b, key, server.encryption.salt!, server.encryption.check!);
    await b.setEncrypted("personal", false);
    await b.write("personal", "late", "page", { title: "Late", parent: null });

    expect(await push(b, server)).toMatchObject({ pushed: 1, locked: 0 });
    expect(serverText()).not.toContain('"Late"');
  });

  it("keeps a database shown as a calendar plain, with its rows, as it turns on, with nothing refused", async () => {
    await a.write("personal", "db", "page", { title: "Events", parent: null, position: "V" });
    await a.write("personal", "row", "page", { title: "Party", parent: "db", position: "V" });
    await a.write("personal", "cal", "calendar", { database: "db", name: "Events", position: "V" });
    await a.write("personal", "diary", "page", { title: "Diary", parent: null, position: "W" });
    // More pages than the rewrite writes at once, so that the space's pages and the rest go in writes of their own.
    await a.writeMany(
      "personal",
      Array.from({ length: 250 }, (_, index) => ({
        record: `filler${index}`,
        type: "page",
        set: { title: `Page ${index}`, parent: null, position: "X" },
      })),
    );
    await sync(a);
    const refused: unknown[] = [];
    const push = server.push.bind(server);
    server.push = (space, changes) =>
      push(space, changes).catch((error: unknown) => {
        refused.push(error);
        throw error;
      });
    // The background sync, which pushes a second after writes: between the rewrite's, every other one, say.
    const writeMany = a.writeMany.bind(a);
    let writes = 0;
    a.writeMany = async (...args) => {
      const changes = await writeMany(...args);
      if (++writes % 2 === 0) await sync(a);
      return changes;
    };

    await turnOn();

    expect(refused).toEqual([]);

    expect(server.encryption.state).toBe("on");
    expect(await loadRewrites(a)).toEqual([]);
    const records = (await server.records("personal", null)).records;
    const fields = (id: string) => records.find((record) => record.id === id)?.fields;
    expect(fields("db")).toMatchObject({ title: "Events", plain: true });
    expect(fields("row")).toMatchObject({ title: "Party", plain: true });
    expect(fields("cal")).toMatchObject({ name: "Events" });
    expect(isSealed(fields("diary")?.title)).toBe(true);
  });

  it("keeps a page shared by link plain, with its subpages, as it turns on", async () => {
    await a.write("personal", "trip", "page", { title: "Trip", parent: null, position: "V" });
    await a.write("personal", "route", "page", { title: "Route", parent: "trip", position: "V" });
    await a.write("personal", "b1", "block", { page: "route", parent: null, position: "V", kind: "paragraph" });
    await a.write("personal", "diary", "page", { title: "Diary", parent: null, position: "W" });
    await sync(a);
    server.links.set("personal", ["trip", "gone"]);

    await turnOn();

    expect(await loadRewrites(a)).toEqual([]);
    const records = (await server.records("personal", null)).records;
    const fields = (id: string) => records.find((record) => record.id === id)?.fields;
    expect(fields("trip")).toMatchObject({ title: "Trip", plain: true });
    expect(fields("route")).toMatchObject({ title: "Route", plain: true });
    expect(fields("b1")).toMatchObject({ kind: "paragraph" });
    expect(isSealed(fields("diary")?.title)).toBe(true);
  });

  it.each([
    ["from the start", null],
    ["past the pages", { step: "records", after: "1:" }],
    ["at the push", { step: "push", after: null }],
  ] as const)("goes on %s past an older app's run, whose changes the server refused", async (_, stopped) => {
    await a.write("personal", "db", "page", { title: "Events", parent: null, position: "V" });
    await a.write("personal", "row", "page", { title: "Party", parent: "db", position: "V" });
    await a.write("personal", "text", "block", { page: "row", parent: null, position: "V", content: "Bring cake" });
    await a.write("personal", "cal", "calendar", { database: "db", name: "Events", position: "V" });
    await sync(a);
    const key = generateKey();
    const salt = newSalt();
    const keys = await deriveKeys(key, salt);
    const check = await makeCheck(keys);
    server.startEncryption(salt, check);
    await keepKey(a, key, salt, check, keys);
    await sync(a);
    // Waiting, sealed, as an older app's rewrite left them: the server refuses the calendar of a sealed database.
    const all = await a.all("personal");
    await a.writeMany(
      "personal",
      all.map((record) => ({ record: record.id, type: record.type, set: { ...record.fields } })),
      { quiet: true },
    );
    expect(await push(a, server)).toMatchObject({ locked: 1 });
    if (stopped !== null) {
      const job = { kind: "enable" } as const;
      await transact(a.db, ["meta"], "readwrite", (transaction) => {
        transaction
          .objectStore("meta")
          .put([{ job, spaces: ["personal"], space: 0, done: 0, error: "push-stalled", ...stopped }], "rewrites");
      });
      await runRewrites(context(a));
    } else {
      await startRewrite(context(a), { kind: "enable" });
    }

    expect(server.encryption.state).toBe("on");
    expect(await loadRewrites(a)).toEqual([]);
    const records = (await server.records("personal", null)).records;
    const fields = (id: string) => records.find((record) => record.id === id)?.fields;
    expect(fields("db")).toMatchObject({ title: "Events", plain: true });
    expect(fields("row")).toMatchObject({ title: "Party", plain: true });
    expect(fields("text")).toMatchObject({ content: "Bring cake" });
    expect(fields("cal")).toMatchObject({ name: "Events" });
  });

  it("seals files, and shares a page with its files in plaintext, then seals it again", async () => {
    await turnOn();
    const file = await addFile(a, "personal", new Blob(["a private picture"], { type: "image/png" }), "me.png");
    await a.write("personal", "page1", "page", { title: "Album", parent: null });
    await a.write("personal", "img", "block", { page: "page1", kind: "image", props: { url: fileUrl(file) } });
    await sync(a);
    const sealed = server.files.get(`personal/${file}`)!;
    expect(isSealed(sealed.name)).toBe(true);
    expect(sealed.type).toBe("application/octet-stream");
    expect(await sealed.blob.text()).not.toContain("private");
    expect((await a.get("personal", "img"))?.fields.files).toEqual([file]);

    // A third device downloads it and opens it.
    await takeKey(b, (await readKey(a))!, server.encryption.salt!, server.encryption.check!);
    await sync(b);
    await fetchImages(b, server);
    const opened = await localFile(b, "personal", file);
    expect(opened?.name).toBe("me.png");
    expect(opened?.type).toBe("image/png");
    expect(await opened?.blob.text()).toBe("a private picture");

    await startRewrite(context(a), { kind: "share-page", space: "personal", page: "page1" });
    const shared = (await server.records("personal", null)).records;
    expect(shared.find((record) => record.id === "page1")?.fields).toMatchObject({ title: "Album", plain: true });
    expect(shared.find((record) => record.id === "img")?.fields.kind).toBe("image");
    expect(server.files.get(`personal/${file}`)?.name).toBe("me.png");

    // A new subpage of a shared page is plain too.
    await a.write("personal", "sub", "page", { title: "Holidays", parent: "page1" });
    await sync(a);
    expect((await server.records("personal", null)).records.find((record) => record.id === "sub")?.fields.title).toBe(
      "Holidays",
    );

    await startRewrite(context(a), { kind: "seal-page", space: "personal", page: "page1" });
    const again = (await server.records("personal", null)).records;
    expect(isSealed(again.find((record) => record.id === "sub")?.fields.title)).toBe(true);
    expect(isSealed(server.files.get(`personal/${file}`)?.name)).toBe(true);
    expect(server.log).toEqual([]);
  });

  it("shares a row made sealed by a device that didn't know its database had become a calendar's", async () => {
    const key = await turnOn();
    await a.write("personal", "db", "page", { title: "Tasks", parent: null, position: "V" });
    await sync(a);
    await takeKey(b, key, server.encryption.salt!, server.encryption.check!);
    await sync(b);

    // a shows the database as a calendar; b, not knowing yet, adds a row to it, with a block: both sealed.
    await startRewrite(context(a), { kind: "share-page", space: "personal", page: "db" });
    await a.write("personal", "cal", "calendar", { database: "db", name: "Tasks", position: "V" });
    await sync(a);
    await b.write("personal", "row", "page", { title: "Project A3", parent: "db", position: "V" });
    await b.write("personal", "note", "block", { page: "row", parent: null, position: "V", content: "Slides" });
    await push(b, server);
    const fields = async (id: string) =>
      (await server.records("personal", null)).records.find((record) => record.id === id)?.fields;
    expect(isSealed((await fields("row"))?.title)).toBe(true);

    // Once b pulls the database plain, it shares the row, with its block; then nothing's left.
    await sync(b);
    expect(strayPages(await b.all("personal"))).toEqual(["row"]);
    await shareStrayPages(context(b));
    expect(await fields("row")).toMatchObject({ title: "Project A3", plain: true });
    expect(await fields("note")).toMatchObject({ content: "Slides" });
    expect(strayPages(await b.all("personal"))).toEqual([]);
    await sync(a);
    expect(strayPages(await a.all("personal"))).toEqual([]);
    await shareStrayPages(context(a));
    expect(await loadRewrites(a)).toEqual([]);
  });

  it("leaves a page sealed under a sealed one, and one in a link's plain subtree, as they are", () => {
    const page = (id: string, parent: string | null, plain?: boolean, purged?: boolean) => ({
      space: "personal",
      id,
      type: "page",
      fields: { parent, ...(plain === undefined ? {} : { plain }), ...(purged ? { purged } : {}) },
      stamps: {},
    });
    expect(
      strayPages([
        page("top", null),
        page("sub", "top"),
        page("shared", "top", true),
        page("shared-sub", "shared", true),
        page("left", "shared"),
        page("under-left", "left"),
        page("purged", "shared", undefined, true),
      ]),
    ).toEqual(["left"]);
  });

  it("turns off, everything in plaintext again, and forgets the key", async () => {
    await a.write("personal", "page1", "page", { title: "Notes", parent: null });
    await makeVersion(a, "personal", "page1");
    await sync(a);
    await turnOn();
    server.encryption = { ...server.encryption, state: "disabling" };

    await startRewrite(context(a), { kind: "disable" });

    expect(server.encryption).toEqual({ state: "off", salt: null, check: null });
    expect(server.members.get("personal")?.encrypted).toBe(false);
    const records = (await server.records("personal", null)).records;
    expect(records.find((record) => record.id === "page1")?.fields.title).toBe("Notes");
    expect([...server.versions.values()].some((version) => isSealedSnapshot(version.snapshot))).toBe(false);
    expect(await loadKeys(a)).toBeNull();
  });

  it("forgets a key that isn't the account's any more", async () => {
    await turnOn();
    expect(await loadKeys(a)).not.toBeNull();
    server.encryption = { state: "enabling", salt: newSalt(), check: server.encryption.check };
    await pull(a, server);
    expect(await loadKeys(a)).toBeNull();
    await forgetKey(a);
  });
});
