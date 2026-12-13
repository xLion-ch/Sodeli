import { api, ApiError, type BackupRow } from "../api/client";
import type { Export } from "../export/exportPages";
import { zip } from "../export/zip";
import { backupName, FORMAT, MANIFEST, readBackup, readJson, readManifest, type ServerManifest } from "./format";

/** Rows go back to the server in requests of about this many bytes of JSON, below a shared webspace's limits. */
const BATCH_BYTES = 1_000_000;

/** The server's key in the ZIP, as in the hourly backup's WebDAV. */
const KEY = "secret-key";

/** How far a backup or a restore of the server is: done of total steps, a table or a file each. */
export type Progress = (done: number, total: number) => void;

/**
 * The admin's backup of the whole server: every table the server names, a page of rows at a time, into
 * `tables/<table>.json`, every file's contents, into `files/<space>/<id>`, and the server's key, which the tables'
 * second-factor secrets are sealed with, into `secret-key` (servers before it have none). The server does nothing
 * long; the app fetches and zips. Answers the ZIP, and how many files the server didn't have.
 */
export async function backUpServer(
  progress: Progress = () => {},
  now = new Date(),
): Promise<{ backup: Export; missing: number }> {
  const { migrations, tables } = await api.serverBackup();
  const manifest: ServerManifest = {
    format: FORMAT,
    version: 1,
    kind: "server",
    createdAt: now.toISOString(),
    migrations,
    tables,
  };
  const entries: { path: string; content: string | Uint8Array }[] = [
    { path: MANIFEST, content: JSON.stringify(manifest, null, 2) },
  ];
  let files: BackupRow[] = [];
  for (const [index, table] of tables.entries()) {
    progress(index, tables.length + 1);
    const rows: BackupRow[] = [];
    let after: string[] | null = null;
    for (;;) {
      const page: { rows: BackupRow[]; next: string[] | null } = await api.serverBackupRows(table, after);
      rows.push(...page.rows);
      if (page.next === null) break;
      after = page.next;
    }
    if (table === "files") files = rows;
    entries.push({ path: `tables/${table}.json`, content: JSON.stringify(rows) });
  }
  try {
    entries.push({ path: KEY, content: `${(await api.serverBackupKey()).key}\n` });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  let missing = 0;
  for (const [index, file] of files.entries()) {
    progress(tables.length + index / files.length, tables.length + 1);
    const space = file.space_id ?? "";
    const id = file.id ?? "";
    try {
      const { blob } = await api.serverBackupFile(space, id);
      entries.push({ path: `files/${space}/${id}`, content: new Uint8Array(await blob.arrayBuffer()) });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      missing++;
    }
  }
  progress(1, 1);
  return { backup: { name: backupName("server", now), type: "application/zip", data: zip(entries, now) }, missing };
}

/**
 * Restores the admin's backup onto an empty server, with its setup code: the tables in their order, in batches, then
 * the files, and the server's key where the backup has one. Interrupted, it can run again from the start, which empties what it restored. Throws NotABackup for a
 * file that isn't one, and the server's ApiError for a wrong code ("wrong-setup-code"), a server that isn't empty
 * ("setup-done"), or one of another version ("schema-differs").
 */
export async function restoreServer(archive: Uint8Array, code: string, progress: Progress = () => {}): Promise<void> {
  const files = await readBackup(archive);
  const manifest = readManifest(files, "server");
  const contents = [...files.keys()].filter((path) => /^files\/[A-Za-z0-9_-]{22}\/[A-Za-z0-9_-]{22}$/.test(path));
  const total = manifest.tables.length + contents.length + 1;
  const { token } = await api.restoreBegin(code, manifest.migrations);
  for (const [index, table] of manifest.tables.entries()) {
    progress(index, total);
    let batch: BackupRow[] = [];
    let bytes = 0;
    for (const row of readJson<BackupRow[]>(files, `tables/${table}.json`, [])) {
      const size = JSON.stringify(row).length;
      if (batch.length > 0 && bytes + size > BATCH_BYTES) {
        await api.restoreRows(token, table, batch);
        batch = [];
        bytes = 0;
      }
      batch.push(row);
      bytes += size;
    }
    if (batch.length > 0) await api.restoreRows(token, table, batch);
  }
  for (const [index, path] of contents.entries()) {
    progress(manifest.tables.length + index, total);
    const [, space, id] = path.split("/");
    const data = files.get(path)!;
    await api.restoreFile(token, space!, id!, new Uint8Array(data));
  }
  const key = files.get(KEY);
  if (key) await api.restoreKey(token, new TextDecoder().decode(key).trim());
  await api.restoreFinish(token);
  progress(total, total);
}
