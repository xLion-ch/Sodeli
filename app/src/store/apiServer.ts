import { api } from "../api/client";
import type { SyncServer } from "./sync";

/** The sync's server: the API, at /api on the page's own origin. */
export const apiServer: SyncServer = {
  config: () => api.config(),
  spaces: () => api.spaces(),
  push: (space, changes) => api.pushChanges(space, changes),
  pull: (space, after) => api.pullChanges(space, after),
  records: (space, after) => api.records(space, after),
  pushVersions: (space, versions) => api.pushVersions(space, versions),
  uploadFile: (space, id, file) => api.uploadFile(space, id, file),
  downloadFile: (space, id) => api.downloadFile(space, id),
};
