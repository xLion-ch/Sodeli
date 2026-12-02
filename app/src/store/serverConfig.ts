import { result, transact } from "./db";
import type { LocalStore } from "./store";

/**
 * What the server's config.php tells the app (GET /api/config): the file blocks the editor offers, the largest file
 * it may upload, and how many bytes this account may still upload (null for no limit). The sync fetches it as it
 * pulls, and the device keeps it, so that it holds offline too. Until then, no limits and every block. And whether it
 * sends tasks' reminders, with the key browsers subscribe to them with (base64url), or null; whether it sends
 * emails (config.php's mail); and, for an admin, a newer release the server found, or null.
 */
export interface ServerConfig {
  files: { blocks: FileBlock[]; maxFileBytes: number | null; room: number | null };
  reminders: { publicKey: string } | null;
  mail: boolean;
  update: string | null;
}

/** The editor's file blocks, in the order it offers them. */
export const FILE_BLOCKS = ["image", "video", "audio", "file"] as const;
export type FileBlock = (typeof FILE_BLOCKS)[number];

export const DEFAULT_CONFIG: ServerConfig = {
  files: { blocks: [...FILE_BLOCKS], maxFileBytes: null, room: null },
  reminders: null,
  mail: false,
  update: null,
};

export function isFileBlock(type: string): type is FileBlock {
  return (FILE_BLOCKS as readonly string[]).includes(type);
}

/** The server's config as this device last heard it, or the defaults. */
export async function loadServerConfig(store: LocalStore): Promise<ServerConfig> {
  const kept = await transact(store.db, ["meta"], "readonly", (transaction) =>
    result(transaction.objectStore("meta").get("serverConfig") as IDBRequest<unknown>),
  );
  return parse(kept);
}

/** Keeps the server's config on the device, and tells the app if it changed. */
export async function keepServerConfig(store: LocalStore, config: unknown): Promise<void> {
  const next = parse(config);
  const changed = await transact(store.db, ["meta"], "readwrite", async (transaction) => {
    const meta = transaction.objectStore("meta");
    const before = parse(await result(meta.get("serverConfig") as IDBRequest<unknown>));
    if (JSON.stringify(before) === JSON.stringify(next)) return false;
    meta.put(next, "serverConfig");
    return true;
  });
  if (changed) store.changed();
}

/** A config as the server sent it, or as kept: what it names that the app knows, else the defaults. */
function parse(value: unknown): ServerConfig {
  const files = (value as { files?: { blocks?: unknown; maxFileBytes?: unknown; room?: unknown } } | undefined)?.files;
  const blocks = files?.blocks;
  const publicKey = (value as { reminders?: { publicKey?: unknown } | null } | undefined)?.reminders?.publicKey;
  const update = (value as { update?: unknown } | undefined)?.update;
  return {
    files: {
      blocks: Array.isArray(blocks) ? FILE_BLOCKS.filter((block) => blocks.includes(block)) : [...FILE_BLOCKS],
      maxFileBytes: bytes(files?.maxFileBytes),
      room: bytes(files?.room),
    },
    reminders: typeof publicKey === "string" && /^[A-Za-z0-9_-]{80,100}$/.test(publicKey) ? { publicKey } : null,
    mail: (value as { mail?: unknown } | undefined)?.mail === true,
    update: typeof update === "string" && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(update) ? update : null,
  };
}

function bytes(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
