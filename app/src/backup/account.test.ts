import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { zip } from "../export/zip";
import { deleteDatabase } from "../store/db";
import { FakeServer } from "../store/fakeServer";
import { addFile, fileUrl, localFile } from "../store/files";
import { createPage, listPages, renamePage } from "../store/pages";
import { renameSpace } from "../store/spaces";
import { LocalStore } from "../store/store";
import { pull, push, pushFiles, pushVersions } from "../store/sync";
import { localVersions, makeVersion, nextUpload } from "../store/versions";
import { backUpAccount, type BackupServer, restoreAccount } from "./account";
import { NotABackup } from "./format";

const MINE = "sodeli-backup-test";
const THEIRS = "sodeli-backup-test-restored";
let store: LocalStore;
let restored: LocalStore;
let server: FakeServer & BackupServer;

beforeEach(async () => {
  store = await LocalStore.openNamed(MINE);
  restored = await LocalStore.openNamed(THEIRS);
  const fake = new FakeServer();
  server = Object.assign(fake, {
    allVersions: (space: string) =>
      Promise.resolve({
        versions: [...fake.versions.entries()]
          .filter(([key]) => key.startsWith(`${space}/`))
          .map(([, version]) => ({ ...version, author: "Ada", device: "Laptop" })),
        next: null,
      }),
  });
  await pull(store, server);
});

afterEach(async () => {
  store.close();
  restored.close();
  await deleteDatabase(MINE);
  await deleteDatabase(THEIRS);
});

describe("an account's backup", () => {
  it("restores every space as a new one, with its pages, versions and files", async () => {
    await renameSpace(store, "personal", "Home");
    const page = await createPage(store, "personal", null);
    await renamePage(store, "personal", page, "Trip");
    const file = await addFile(store, "personal", new Blob(["the tent"], { type: "image/png" }), "tent.png");
    await store.write("personal", "b1", "block", { page, kind: "image", props: { url: fileUrl(file) } });
    await makeVersion(store, "personal", page);
    await push(store, server);
    await pushFiles(store, server);
    await pushVersions(store, server);
    // One more version, made here and not uploaded.
    await renamePage(store, "personal", page, "Trip to the sea");
    await makeVersion(store, "personal", page);

    const { backup, missing } = await backUpAccount(store, server, new Date("2026-11-30T12:00:00Z"));
    expect(backup.name).toBe("Sodeli backup 2026-11-30.zip");
    expect(missing).toBe(0);

    const [space] = await restoreAccount(restored, backup.data, "Personal");
    expect(space).not.toBe("personal");
    expect((await restored.get(space!, space!))?.fields.name).toBe("Home");
    expect((await listPages(restored, space!)).map((restoredPage) => restoredPage.title)).toEqual(["Trip to the sea"]);
    expect((await restored.get(space!, "b1"))?.fields.page).toBe(page);
    const restoredFile = await localFile(restored, space!, file);
    expect(await restoredFile?.blob.text()).toBe("the tent");
    expect(restoredFile?.pending).toBe(true);
    expect((await localVersions(restored, space!, page)).map((version) => version.snapshot?.title)).toEqual([
      "Trip to the sea",
      "Trip",
    ]);
    expect((await nextUpload(restored, 20))?.versions).toHaveLength(2);
    // It all syncs from there, as a space made on this device.
    expect((await restored.spaces()).find((known) => known.id === space)?.role).toBe("owner");
    expect(await restored.pending()).toBeGreaterThan(0);
  });

  it("refuses a file that isn't one", async () => {
    await expect(restoreAccount(restored, new TextEncoder().encode("no zip"), "Personal")).rejects.toThrow(NotABackup);
    await expect(restoreAccount(restored, zip([{ path: "notes.md", content: "# Notes" }]), "Personal")).rejects.toThrow(
      NotABackup,
    );
  });
});
