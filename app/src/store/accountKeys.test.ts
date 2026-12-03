import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetAccountKeys } from "./accountKeys";
import { deleteAllAccounts, deleteOtherAccounts, localStores, openDatabase } from "./db";
import { memoryStorage } from "./memoryStorage";

vi.stubGlobal("localStorage", memoryStorage());

const KEYS = [
  'sodeli.unsaved.sodeli-1.["s","p"]',
  "sodeli.tabs.sodeli-1",
  "sodeli.view.sodeli-1.database",
  "sodeli.tabs.sodeli-12",
  "sodeli.session",
  "sodeli.pdfExport",
];

beforeEach(() => {
  localStorage.clear();
  for (const key of KEYS) localStorage.setItem(key, "x");
});

describe("forgetAccountKeys", () => {
  it("forgets one account's keys", () => {
    forgetAccountKeys({ name: "sodeli-1" });
    expect(Object.keys(localStorage).sort()).toEqual(["sodeli.pdfExport", "sodeli.session", "sodeli.tabs.sodeli-12"]);
  });

  it("forgets every account's keys but one", () => {
    forgetAccountKeys({ except: "sodeli-12" });
    expect(Object.keys(localStorage).sort()).toEqual(["sodeli.pdfExport", "sodeli.session", "sodeli.tabs.sodeli-12"]);
  });

  it("forgets every account's keys, and none of the device's", () => {
    forgetAccountKeys("all");
    expect(Object.keys(localStorage).sort()).toEqual(["sodeli.pdfExport", "sodeli.session"]);
  });
});

describe("deleting accounts' local stores", () => {
  it("deletes the others' stores and keys, or everyone's", async () => {
    (await openDatabase("sodeli-1")).close();
    (await openDatabase("sodeli-12")).close();

    await deleteOtherAccounts(12);
    expect(await localStores()).toEqual(["sodeli-12"]);
    expect(Object.keys(localStorage)).not.toContain("sodeli.tabs.sodeli-1");
    expect(Object.keys(localStorage)).toContain("sodeli.tabs.sodeli-12");

    await deleteAllAccounts();
    expect(await localStores()).toEqual([]);
    expect(Object.keys(localStorage).sort()).toEqual(["sodeli.pdfExport", "sodeli.session"]);
  });
});
