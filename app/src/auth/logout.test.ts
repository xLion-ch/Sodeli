import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { databaseName, deleteDatabase } from "../store/db";
import { FakeServer } from "../store/fakeServer";
import { LocalStore } from "../store/store";
import { closeLogoutQuestion, requestLogout, syncAndLogout, useLogoutQuestion } from "./logout";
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
  it("deletes the local store at once when everything is pushed", async () => {
    (await LocalStore.open(USER.id)).close();

    await requestLogout();

    expect(getSession()).toBeNull();
    expect(await databases()).not.toContain(databaseName(USER.id));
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
