import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { databaseName, deleteDatabase } from "../store/db";
import { FakeServer } from "../store/fakeServer";
import { memoryStorage } from "../store/memoryStorage";
import { LocalStore } from "../store/store";
import { type PageSync, trackOpenPage } from "../editor/pageSync";
import { closeLogoutQuestion, logout, requestLogout, syncAndLogout, useLogoutQuestion } from "./logout";
import { getSession, setSession } from "./session";

const server = vi.hoisted(() => ({ current: null as FakeServer | null }));

vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  api: { logout: () => Promise.resolve() },
}));
vi.mock("../store/apiServer", () => ({
  apiServer: {
    spaces: () => server.current!.spaces(),
    push: (space: string, changes: never[]) => server.current!.push(space, changes),
    pull: (space: string, after: number) => server.current!.pull(space, after),
    records: (space: string, after: string | null) => server.current!.records(space, after),
  },
}));
// The question's state, read outside React.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
}));

vi.stubGlobal("localStorage", memoryStorage());

const USER = { id: 7, email: "a@example.com", name: "A", isAdmin: false, twoFactor: false };

async function databases(): Promise<string[]> {
  return (await indexedDB.databases()).map((db) => db.name!);
}

beforeEach(() => {
  server.current = new FakeServer();
  setSession({ token: "t", user: USER });
});

afterEach(async () => {
  closeLogoutQuestion();
  await deleteDatabase(databaseName(USER.id));
});

describe("logout", () => {
  it("asks first even when everything is pushed, and then deletes the local store", async () => {
    (await LocalStore.open(USER.id)).close();

    const settled = vi.fn();
    void requestLogout().then(settled);
    await vi.waitFor(() =>
      expect(useLogoutQuestion()).toEqual(expect.objectContaining({ pending: 0, encrypted: false })),
    );
    expect(getSession()).not.toBeNull();

    await logout();

    await vi.waitFor(() => expect(settled).toHaveBeenCalled());
    expect(getSession()).toBeNull();
    expect(await databases()).not.toContain(databaseName(USER.id));
  });

  it("forgets what localStorage keeps of the account, and nothing of the device's or other accounts'", async () => {
    (await LocalStore.open(USER.id)).close();
    const name = databaseName(USER.id);
    localStorage.setItem(`sodeli.unsaved.${name}.["personal","page"]`, "[]");
    localStorage.setItem(`sodeli.tabs.${name}`, "{}");
    localStorage.setItem(`sodeli.view.${name}.database`, "{}");
    localStorage.setItem(`sodeli.tabs.${name}0`, "{}");
    localStorage.setItem("sodeli.pdfExport", "{}");

    await logout();

    expect(Object.keys(localStorage).sort()).toEqual(["sodeli.pdfExport", `sodeli.tabs.${name}0`]);
    localStorage.clear();
  });

  it("saves what's typed in open pages before it counts the changes waiting", async () => {
    const store = await LocalStore.open(USER.id);
    const untrack = trackOpenPage({
      flush: () => store.write("personal", "typed", "block", { text: "just now" }).then(() => {}),
    } as unknown as PageSync);

    void requestLogout();

    await vi.waitFor(() => expect(useLogoutQuestion()?.pending).toBe(1));
    untrack();
    store.close();
  });

  it("asks first when changes wait, and keeps everything until answered", async () => {
    const store = await LocalStore.open(USER.id);
    await store.write("personal", "r", "block", { text: "unsynced" });
    store.close();

    const settled = vi.fn();
    void requestLogout().then(settled);
    await vi.waitFor(() => expect(useLogoutQuestion()?.pending).toBe(1));

    expect(getSession()).not.toBeNull();
    closeLogoutQuestion();
    await vi.waitFor(() => expect(settled).toHaveBeenCalled());
    expect(await databases()).toContain(databaseName(USER.id));
  });

  it("syncs, then logs out", async () => {
    const store = await LocalStore.open(USER.id);
    const change = await store.write("personal", "r", "block", { text: "unsynced" });
    store.close();

    await syncAndLogout();

    expect(server.current!.ids("personal")).toEqual([change.id]);
    expect(getSession()).toBeNull();
    expect(await databases()).not.toContain(databaseName(USER.id));
  });

  it("stays logged in when the sync fails", async () => {
    const store = await LocalStore.open(USER.id);
    await store.write("personal", "r", "block", { text: "unsynced" });
    store.close();
    server.current!.offline = true;

    await expect(syncAndLogout()).rejects.toThrow();

    expect(getSession()).not.toBeNull();
    expect(await databases()).toContain(databaseName(USER.id));
  });
});
