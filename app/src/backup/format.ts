import { unzip } from "../import/unzip";

/**
 * Sodeli's backups, as ZIPs that say what they are in `sodeli-backup.json`: an account's (its spaces, made on the
 * device, restored as new spaces on any server: account.ts), or a whole server's (its tables and files, made by the
 * admin, restored onto an empty server: server.ts).
 */

export const MANIFEST = "sodeli-backup.json";
export const FORMAT = "sodeli-backup";

export interface AccountManifest {
  format: typeof FORMAT;
  version: 1;
  kind: "account";
  createdAt: string;
  spaces: { id: string; name: string | null; icon?: string | null; personal: boolean }[];
}

export interface ServerManifest {
  format: typeof FORMAT;
  version: 1;
  kind: "server";
  createdAt: string;
  migrations: string[];
  tables: string[];
}

/** A file that isn't a backup, or not of the kind expected, or of a newer version. */
export class NotABackup extends Error {}

/**
 * A backup's files, by path. Throws NotABackup for a file that isn't a ZIP. A ZIP of a folder that holds the backup,
 * such as the copy a sync tool makes of the server's nightly one, reads as the backup in it.
 */
export async function readBackup(archive: Uint8Array): Promise<Map<string, Uint8Array>> {
  let files: Map<string, Uint8Array>;
  try {
    files = new Map((await unzip(archive)).map((file) => [file.path, file.data]));
  } catch {
    throw new NotABackup();
  }
  if (files.has(MANIFEST)) return files;
  const inner = [...files.keys()].find((path) => /^[^/]+\/[^/]+$/.test(path) && path.endsWith(`/${MANIFEST}`));
  if (!inner) return files;
  const folder = inner.slice(0, -MANIFEST.length);
  return new Map(
    [...files].filter(([path]) => path.startsWith(folder)).map(([path, data]) => [path.slice(folder.length), data]),
  );
}

/** The files of a backup by path, and its manifest, checked to be of the kind expected. */
export function readManifest<K extends "account" | "server">(
  files: Map<string, Uint8Array>,
  kind: K,
): K extends "account" ? AccountManifest : ServerManifest {
  const raw = files.get(MANIFEST);
  let manifest: unknown;
  try {
    manifest = raw ? JSON.parse(new TextDecoder().decode(raw)) : null;
  } catch {
    manifest = null;
  }
  const { format, version, kind: found } = (manifest ?? {}) as { format?: unknown; version?: unknown; kind?: unknown };
  if (format !== FORMAT || version !== 1 || found !== kind) throw new NotABackup();
  return manifest as K extends "account" ? AccountManifest : ServerManifest;
}

/** A JSON file of the backup, or `fallback` when it isn't there. */
export function readJson<T>(files: Map<string, Uint8Array>, path: string, fallback: T): T {
  const raw = files.get(path);
  if (!raw) return fallback;
  try {
    return JSON.parse(new TextDecoder().decode(raw)) as T;
  } catch {
    throw new NotABackup();
  }
}

/** The backup's file name, with today's date. */
export function backupName(kind: "account" | "server", now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return kind === "account" ? `Sodeli backup ${day}.zip` : `Sodeli server backup ${day}.zip`;
}

/** The ids of the files JSON text refers to. */
export function fileRefs(json: string): string[] {
  return [...new Set([...json.matchAll(/sodeli-file:([A-Za-z0-9_-]{22})/g)].map((match) => match[1]!))];
}
