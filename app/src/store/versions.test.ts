import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { addProperty, addRow, cellField, createDatabase, setCell } from "./databases";
import { deleteDatabase } from "./db";
import { FakeServer } from "./fakeServer";
import { createPage, renamePage } from "./pages";
import { LocalStore } from "./store";
import { pushVersions } from "./sync";
import { VERSION_CAP, VERSION_PAUSE, Versioner } from "./versioner";
import {
  keepListed,
  keepSnapshot,
  localVersion,
  localVersions,
  makeVersion,
  restoreVersion,
  snapshotOf,
} from "./versions";

const NAME = "sodeli-versions-test";
const SPACE = "personal";
let store: LocalStore;

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

async function write(page: string, block: string, text: string): Promise<void> {
  await store.write(SPACE, block, "block", {
    page,
    position: "V",
    kind: "paragraph",
    props: {},
    content: [{ type: "text", text, styles: {} }],
  });
}

/** Timers the test moves by hand. */
class Clock {
  time = 1_000_000;
  private timers = new Map<number, { at: number; callback: () => void }>();
  private next = 1;
  readonly api = {
    now: () => this.time,
    setTimeout: (callback: () => void, delay: number) => {
      const id = this.next++;
      this.timers.set(id, { at: this.time + delay, callback });
      return id;
    },
    clearTimeout: (id: unknown) => void this.timers.delete(id as number),
  };

  advance(ms: number): void {
    this.time += ms;
    for (const [id, timer] of [...this.timers]) {
      if (timer.at > this.time) continue;
      this.timers.delete(id);
      timer.callback();
    }
  }
}

/** Lets the versioner's queued work finish. */
async function settle(versioner: Versioner): Promise<void> {
  await versioner.flush();
}

describe("versions", () => {
  it("snapshots a page, and makes no new version while nothing changed", async () => {
    store = await LocalStore.openNamed(NAME);
    const page = await createPage(store, SPACE, null);
    await renamePage(store, SPACE, page, "Notes");
    await write(page, "b1", "First");

    const first = await makeVersion(store, SPACE, page);
    expect(first?.snapshot).toMatchObject({ title: "Notes", icon: null, cover: null, blocks: [{ id: "b1" }] });
    expect(first?.pending).toBe(true);
    expect(await makeVersion(store, SPACE, page)).toBeNull();

    await write(page, "b1", "Changed");
    expect(await makeVersion(store, SPACE, page)).not.toBeNull();
    expect((await localVersions(store, SPACE, page)).length).toBe(2);
    expect(await makeVersion(store, SPACE, "missing")).toBeNull();
  });

  it("uploads versions once, and keeps what the server lists", async () => {
    store = await LocalStore.openNamed(NAME);
    const server = new FakeServer(SPACE);
    const page = await createPage(store, SPACE, null);
    const version = (await makeVersion(store, SPACE, page))!;

    expect(await pushVersions(store, server)).toBe(1);
    expect(await pushVersions(store, server)).toBe(0);
    expect(server.versions.size).toBe(1);
    expect((await localVersion(store, SPACE, version.id))?.pending).toBe(false);

    // The server names who made it, lists one from another device, and pruned none of ours yet.
    const other = { id: "o".repeat(22), madeAt: 5, author: "Ada", device: "Firefox · Linux" };
    await keepListed(store, SPACE, page, [
      { id: version.id, madeAt: version.madeAt, author: "Ada", device: "Chrome · macOS" },
      other,
    ]);
    const listed = await localVersions(store, SPACE, page);
    expect(listed.map((v) => [v.author, v.device, v.snapshot !== null])).toEqual([
      ["Ada", "Chrome · macOS", true],
      ["Ada", "Firefox · Linux", false],
    ]);
    await keepSnapshot(store, SPACE, other.id, { title: "Old", icon: null, cover: null, blocks: [] });
    expect((await localVersion(store, SPACE, other.id))?.snapshot?.title).toBe("Old");

    // Pruned on the server: gone here too, unless it still waits to be uploaded.
    await renamePage(store, SPACE, page, "New");
    const waiting = (await makeVersion(store, SPACE, page))!;
    await keepListed(store, SPACE, page, [other]);
    expect((await localVersions(store, SPACE, page)).map((v) => v.id)).toEqual([waiting.id, other.id]);
  });
});

describe("restoreVersion", () => {
  it("brings the page back as it was, as changes on top, after keeping it as it is", async () => {
    store = await LocalStore.openNamed(NAME);
    const page = await createPage(store, SPACE, null);
    await renamePage(store, SPACE, page, "Draft");
    await write(page, "kept", "Kept");
    await write(page, "removed-later", "Removed later");
    const old = (await makeVersion(store, SPACE, page))!;

    await renamePage(store, SPACE, page, "Final");
    await store.write(SPACE, "removed-later", "block", { deleted: true });
    await write(page, "kept", "Kept, edited");
    await store.write(SPACE, "added-later", "block", {
      page,
      position: "k",
      kind: "paragraph",
      props: {},
      content: [{ type: "text", text: "Added later", styles: {} }],
    });
    const pending = await store.pending();

    await restoreVersion(store, SPACE, page, old.snapshot!);

    expect(await snapshotOf(store, SPACE, page)).toEqual(old.snapshot);
    expect(await store.pending()).toBeGreaterThan(pending);
    // The page as it was before restoring is a version, to undo the restore by.
    const [before] = await localVersions(store, SPACE, page);
    expect(before!.snapshot?.title).toBe("Final");
    expect(before!.snapshot?.blocks.map((block) => block.id)).toEqual(["kept", "added-later"]);
  });
});

describe("Versioner", () => {
  it("keeps a row's cells in its versions, and brings them back as they were", async () => {
    store = await LocalStore.openNamed(NAME);
    const database = await createDatabase(store, SPACE, null);
    const status = await addProperty(store, SPACE, database, "Status", "text");
    const done = await addProperty(store, SPACE, database, "Done", "checkbox");
    const row = await addRow(store, SPACE, database, { [status]: "Doing" });

    const first = await makeVersion(store, SPACE, row);
    expect(first?.snapshot?.cells).toEqual({ [status]: "Doing" });
    // A page without cells has none in its snapshots.
    expect((await snapshotOf(store, SPACE, database))?.cells).toBeUndefined();

    await setCell(store, SPACE, row, status, "Done");
    await setCell(store, SPACE, row, done, true);
    await restoreVersion(store, SPACE, row, first!.snapshot!);

    const record = await store.get(SPACE, row);
    expect([record?.fields[cellField(status)], record?.fields[cellField(done)]]).toEqual(["Doing", null]);
    // The row as it was just before is a version too.
    expect((await localVersions(store, SPACE, row))[0]?.snapshot?.cells).toEqual({ [status]: "Done", [done]: true });
  });

  it("makes a version after a pause in editing", async () => {
    store = await LocalStore.openNamed(NAME);
    const clock = new Clock();
    const versioner = new Versioner(store, clock.api);
    versioner.start();
    const page = await createPage(store, SPACE, null);
    await write(page, "b1", "a");
    clock.advance(VERSION_PAUSE - 1);
    await write(page, "b1", "ab");
    clock.advance(VERSION_PAUSE - 1);
    expect(await localVersions(store, SPACE, page)).toEqual([]);

    clock.advance(1);
    await settle(versioner);
    expect((await localVersions(store, SPACE, page)).map((v) => v.snapshot?.blocks[0]?.content)).toEqual([
      [{ type: "text", text: "ab", styles: {} }],
    ]);
    versioner.stop();
  });

  it("makes a version at least every so often while editing goes on", async () => {
    store = await LocalStore.openNamed(NAME);
    const clock = new Clock();
    const versioner = new Versioner(store, clock.api);
    versioner.start();
    const page = await createPage(store, SPACE, null);
    for (let typed = 0; typed * 60_000 <= VERSION_CAP; typed++) {
      await write(page, "b1", `text ${typed}`);
      clock.advance(60_000);
    }
    await settle(versioner);
    expect((await localVersions(store, SPACE, page)).length).toBe(1);
    versioner.stop();
  });

  it("makes a version before another device's changes to the page are taken in", async () => {
    store = await LocalStore.openNamed(NAME);
    const clock = new Clock();
    const versioner = new Versioner(store, clock.api);
    versioner.start();
    const page = await createPage(store, SPACE, null);
    await write(page, "b1", "Mine");

    await store.applyPulled(
      SPACE,
      [
        {
          id: "x".repeat(22),
          record: "b1",
          type: "block",
          set: { content: [{ type: "text", text: "Theirs", styles: {} }] },
          hlc: "9".repeat(15) + "-0000-" + "f".repeat(16),
        },
      ],
      1,
    );

    const versions = await localVersions(store, SPACE, page);
    expect(versions.map((v) => v.snapshot?.blocks[0]?.content)).toEqual([[{ type: "text", text: "Mine", styles: {} }]]);
    // Not again for the pause: that version has the edits.
    clock.advance(VERSION_PAUSE);
    await settle(versioner);
    expect((await localVersions(store, SPACE, page)).length).toBe(1);
    versioner.stop();
  });
});
