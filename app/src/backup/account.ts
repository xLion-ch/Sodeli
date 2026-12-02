import { openSnapshot } from "../crypto/files";
import { loadKeys } from "../crypto/keyStore";
import { ApiError, type BackupVersion } from "../api/client";
import type { Export } from "../export/exportPages";
import { zip } from "../export/zip";
import { localFile, restoreFile } from "../store/files";
import { listSpaces, setSpaceIcon } from "../store/spaces";
import type { LocalStore } from "../store/store";
import type { SyncServer } from "../store/sync";
import { restoreVersions, versionsWithSnapshots } from "../store/versions";
import {
  type AccountManifest,
  backupName,
  FORMAT,
  fileRefs,
  MANIFEST,
  readBackup,
  readJson,
  readManifest,
} from "./format";

/** What an account's backup needs of the server: every version of a space, and files not on the device. */
export interface BackupServer extends Pick<SyncServer, "downloadFile"> {
  allVersions(space: string, after: string | null): Promise<{ versions: BackupVersion[]; next: string | null }>;
}

interface BackupRecord {
  id: string;
  type: string;
  fields: Record<string, unknown>;
}

interface BackupFile {
  id: string;
  name: string;
  type: string;
}

/**
 * A backup of every space of the account, made on the device: their records as they are here, changes not pushed yet
 * included, every version of their pages (the server's, and those made here and not uploaded yet), and the files
 * those use, from the device or fetched. Per space, in `spaces/<id>/`: records.json, versions.json, files.json and
 * the files in files/. It needs the server, for the versions. Answers the ZIP, and how many files it couldn't get.
 */
export async function backUpAccount(
  store: LocalStore,
  server: BackupServer,
  now = new Date(),
): Promise<{ backup: Export; missing: number }> {
  const spaces = await listSpaces(store);
  const manifest: AccountManifest = {
    format: FORMAT,
    version: 1,
    kind: "account",
    createdAt: now.toISOString(),
    spaces: spaces.map(({ id, name, icon, personal }) => ({ id, name, icon, personal })),
  };
  const entries: { path: string; content: string | Uint8Array }[] = [
    { path: MANIFEST, content: JSON.stringify(manifest, null, 2) },
  ];
  let missing = 0;
  for (const space of spaces) {
    const folder = `spaces/${space.id}`;
    const records: BackupRecord[] = (await store.all(space.id)).map(({ id, type, fields }) => ({ id, type, fields }));
    const versions = await allVersions(store, server, space.id);
    const recordsJson = JSON.stringify(records);
    const versionsJson = JSON.stringify(versions);
    const files: BackupFile[] = [];
    for (const id of fileRefs(recordsJson + versionsJson)) {
      let file: { name: string; type: string; blob: Blob } | undefined = await localFile(store, space.id, id);
      try {
        file ??= await server.downloadFile(space.id, id);
      } catch (error) {
        // Never uploaded, or gone from the server: the backup goes on without it.
        if (!(error instanceof ApiError)) throw error;
      }
      if (!file) {
        missing++;
        continue;
      }
      files.push({ id, name: file.name, type: file.type });
      entries.push({ path: `${folder}/files/${id}`, content: new Uint8Array(await file.blob.arrayBuffer()) });
    }
    entries.push(
      { path: `${folder}/records.json`, content: recordsJson },
      { path: `${folder}/versions.json`, content: versionsJson },
      { path: `${folder}/files.json`, content: JSON.stringify(files) },
    );
  }
  return { backup: { name: backupName("account", now), type: "application/zip", data: zip(entries, now) }, missing };
}

/** Every version of a space's pages: the server's, page by page, and those here that it doesn't have (yet). */
async function allVersions(
  store: LocalStore,
  server: BackupServer,
  space: string,
): Promise<{ id: string; page: string; madeAt: number; snapshot: unknown }[]> {
  const versions = new Map<string, { id: string; page: string; madeAt: number; snapshot: unknown }>();
  for (const version of await versionsWithSnapshots(store, space)) {
    versions.set(version.id, {
      id: version.id,
      page: version.page,
      madeAt: version.madeAt,
      snapshot: version.snapshot,
    });
  }
  const keys = await loadKeys(store);
  let after: string | null = null;
  for (;;) {
    let page: { versions: BackupVersion[]; next: string | null };
    try {
      page = await server.allVersions(space, after);
    } catch (error) {
      // A space made here and not pushed yet: the server has none of its versions.
      if (error instanceof ApiError && error.status === 404) break;
      throw error;
    }
    for (const { id, page: of, madeAt, snapshot } of page.versions) {
      // The backup holds plaintext, made on the device: a sealed one is opened, or left out if it can't be.
      const opened = await openSnapshot(keys, space, id, of, snapshot);
      if (opened !== null) versions.set(id, { id, page: of, madeAt, snapshot: opened });
    }
    if (page.next === null) break;
    after = page.next;
  }
  return [...versions.values()].sort((a, b) => a.madeAt - b.madeAt);
}

/**
 * Restores an account's backup on this device as new spaces, whatever server it came from: nothing is overwritten,
 * and restoring it twice makes its spaces twice. Their pages, versions and files sync like ones made here. Answers
 * the new spaces' ids. Throws NotABackup for a file that isn't one.
 */
export async function restoreAccount(store: LocalStore, archive: Uint8Array, personalName: string): Promise<string[]> {
  const files = await readBackup(archive);
  const manifest = readManifest(files, "account");
  const made: string[] = [];
  for (const space of manifest.spaces) {
    const folder = `spaces/${space.id}`;
    const records = readJson<BackupRecord[]>(files, `${folder}/records.json`, []);
    const versions = readJson<{ id: string; page: string; madeAt: number; snapshot: unknown }[]>(
      files,
      `${folder}/versions.json`,
      [],
    );
    const fileList = readJson<BackupFile[]>(files, `${folder}/files.json`, []);
    const id = await store.createSpace(space.name ?? (space.personal ? personalName : ""));
    made.push(id);
    if (space.icon) await setSpaceIcon(store, id, space.icon);
    // Files first, so that the pages show them as soon as they're there.
    for (const file of fileList) {
      const data = files.get(`${folder}/files/${file.id}`);
      if (data)
        await restoreFile(store, id, file.id, {
          name: file.name,
          type: file.type,
          blob: new Blob([new Uint8Array(data)]),
        });
    }
    // The space's name is its own; the rest keep their ids, which refer to each other.
    const writes = records
      .filter((record) => record.type !== "space")
      .map(({ id: record, type, fields }) => ({ record, type, set: fields }));
    for (let start = 0; start < writes.length; start += 500) {
      await store.writeMany(id, writes.slice(start, start + 500));
    }
    await restoreVersions(store, id, versions);
  }
  return made;
}
