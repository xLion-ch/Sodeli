import { createContext, useContext } from "react";
import { apiServer } from "./apiServer";
import type { SyncServer } from "./sync";

/** A page's route, as Link and navigate take it: in the account's spaces, or in a read-only link. */
export type PageRoute =
  | { to: "/spaces/$space/pages/$page"; params: { space: string; page: string } }
  | { to: "/shared/$token/$page"; params: { token: string; page: string } };

/**
 * Where pages are shown: in the account's spaces, the default, or through a read-only link (SharedScreen). It tells the
 * components that show pages where a page opens, and where its files come from.
 */
export interface Viewing {
  pageRoute: (space: string, page: string) => PageRoute;
  files: Pick<SyncServer, "downloadFile">;
}

export const ViewingContext = createContext<Viewing>({
  pageRoute: (space, page) => ({ to: "/spaces/$space/pages/$page", params: { space, page } }),
  files: apiServer,
});

/** Where a page opens. */
export function usePageRoute(): Viewing["pageRoute"] {
  return useContext(ViewingContext).pageRoute;
}

/** Where files come from that aren't on this device. */
export function useFileServer(): Viewing["files"] {
  return useContext(ViewingContext).files;
}
