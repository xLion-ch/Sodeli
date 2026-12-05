import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { databaseName, deleteDatabase, MIGRATIONS, type Migration, openDatabase, result, transact } from "./db";

const NAME = "sodeli-test";

afterEach(() => deleteDatabase(NAME));

describe("openDatabase", () => {
  it("creates the newest schema", async () => {
    const db = await openDatabase(NAME);

    expect(db.version).toBe(MIGRATIONS.length);
    expect([...db.objectStoreNames].sort()).toEqual([
      "files",
      "meta",
      "outbox",
      "records",
      "spaces",
      "syncLog",
      "versions",
    ]);
    await transact(db, ["records", "outbox"], "readonly", (transaction) => {
      expect([...transaction.objectStore("records").indexNames].sort()).toEqual([
        "files",
        "links",
        "space",
        "space_page",
        "space_type",
      ]);
      expect([...transaction.objectStore("outbox").indexNames]).toEqual(["space"]);
    });
    db.close();
  });

  it("migrates an older database and keeps its data", async () => {
    const first: Migration = (db) => db.createObjectStore("things", { keyPath: "id" });
    const second: Migration = (_db, transaction) => {
      transaction.objectStore("things").createIndex("kind", "kind");
    };
    const old = await openDatabase(NAME, [first]);
    await transact(old, ["things"], "readwrite", (transaction) => {
      transaction.objectStore("things").put({ id: "a", kind: "x" });
    });
    old.close();

    const db = await openDatabase(NAME, [first, second]);

    expect(db.version).toBe(2);
    const found = await transact(db, ["things"], "readonly", (transaction) =>
      result(transaction.objectStore("things").index("kind").getAll("x")),
    );
    expect(found).toEqual([{ id: "a", kind: "x" }]);
    db.close();
  });

  it("opens the current version again without migrating", async () => {
    let runs = 0;
    const migration: Migration = (db) => {
      runs++;
      db.createObjectStore("things");
    };
    (await openDatabase(NAME, [migration])).close();
    (await openDatabase(NAME, [migration])).close();

    expect(runs).toBe(1);
  });
});

describe("transact", () => {
  it("writes nothing when the work fails", async () => {
    const db = await openDatabase(NAME);

    await expect(
      transact(db, ["meta"], "readwrite", async (transaction) => {
        await result(transaction.objectStore("meta").put(1, "a"));
        throw new Error("no");
      }),
    ).rejects.toThrow("no");

    expect(await transact(db, ["meta"], "readonly", (t) => result(t.objectStore("meta").get("a")))).toBeUndefined();
    db.close();
  });
});

describe("databaseName", () => {
  it("is one per account", () => {
    expect(databaseName(7)).toBe("sodeli-7");
  });
});
