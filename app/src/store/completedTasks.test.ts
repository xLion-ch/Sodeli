import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { changeAccountSettings } from "./accountSettings";
import { hidesCompletedTasks, setHidesCompletedTasks } from "./completedTasks";
import { deleteDatabase } from "./db";
import { LocalStore } from "./store";

const NAME = "sodeli-completed-tasks-test";
const PERSONAL = "personal-space-id-0000";
const SHARED = "shared-space-id-000000";
let store: LocalStore;

afterEach(async () => {
  store?.close();
  await deleteDatabase(NAME);
});

describe("completed tasks per page", () => {
  it("keeps each page's choice in the personal space, for that page alone", async () => {
    store = await LocalStore.openNamed(NAME);
    expect(await setHidesCompletedTasks(store, SHARED, "trip", true)).toBe(false);
    await store.updateSpaces([
      { id: PERSONAL, role: "owner", personal: true },
      { id: SHARED, role: "reader", personal: false },
    ]);

    expect(await hidesCompletedTasks(store, SHARED, "trip")).toBe(false);
    expect(await setHidesCompletedTasks(store, SHARED, "trip", true)).toBe(true);
    expect(await hidesCompletedTasks(store, SHARED, "trip")).toBe(true);
    expect(await hidesCompletedTasks(store, SHARED, "diary")).toBe(false);
    expect(await hidesCompletedTasks(store, PERSONAL, "trip")).toBe(false);
    // Written to the personal space, even for a page of a space the account only reads.
    expect((await store.get(PERSONAL, `v_${SHARED}_trip`))?.type).toBe("page-view");
    expect(await store.get(SHARED, `v_${SHARED}_trip`)).toBeUndefined();

    await setHidesCompletedTasks(store, SHARED, "trip", false);
    expect(await hidesCompletedTasks(store, SHARED, "trip")).toBe(false);
  });

  it("follows the account's setting from before for pages without a choice of their own", async () => {
    store = await LocalStore.openNamed(NAME);
    await store.updateSpaces([{ id: PERSONAL, role: "owner", personal: true }]);
    await changeAccountSettings(store, { hideCompletedTasks: true });

    expect(await hidesCompletedTasks(store, PERSONAL, "trip")).toBe(true);
    await setHidesCompletedTasks(store, PERSONAL, "trip", false);
    expect(await hidesCompletedTasks(store, PERSONAL, "trip")).toBe(false);
    expect(await hidesCompletedTasks(store, PERSONAL, "diary")).toBe(true);
  });
});
