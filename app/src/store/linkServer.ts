import { api, ApiError, type LinkKey } from "../api/client";
import type { SyncServer } from "./sync";

/**
 * The sync's server for a link's pages (SharedScreen), without a login: its records and the changes to them, and,
 * where the link is editable, its edits, through /api/shared/{token}. A link's space is the only one, as an editor's
 * or a reader's. Nothing uploads: the editor offers no files there (no file blocks, no room), and no versions are
 * made.
 */
export function linkServer(link: LinkKey, space: string, editable: boolean): SyncServer {
  return {
    config: () => Promise.resolve({ files: { blocks: [], maxFileBytes: null, room: 0 }, reminders: null, mail: false }),
    spaces: () => Promise.resolve({ spaces: [{ id: space, role: editable ? "editor" : "reader", personal: false }] }),
    push: (_space, changes) => api.pushShared(link, changes),
    pull: (_space, after) => api.sharedChanges(link, after),
    records: () => api.sharedRecords(link),
    pushVersions: () => Promise.resolve({ stored: 0 }),
    uploadFile: () => Promise.reject(new ApiError(403, "read-only")),
    downloadFile: (_space, id) => api.sharedFile(link, id),
  };
}
