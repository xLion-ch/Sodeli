import { api } from "../../api/client";
import { type AccountEncryption, loadAccountEncryption, loadStoredEncryption } from "../../crypto/keyStore";
import { loadRewrites, type RewriteContext, type RewriteProgress } from "../../crypto/rewrite";
import type { LocalStore } from "../../store/store";
import type { Syncer } from "../../store/syncer";
import { useLocalQuery } from "../../store/useStore";

/** The account's encryption as this device knows it: the server's state, whether the key is here, and rewrites. */
export interface EncryptionView {
  account: AccountEncryption;
  hasKey: boolean;
  rewrites: RewriteProgress[];
}

export async function loadEncryptionView(store: LocalStore): Promise<EncryptionView> {
  const [account, stored, rewrites] = await Promise.all([
    loadAccountEncryption(store),
    loadStoredEncryption(store),
    loadRewrites(store),
  ]);
  return { account, hasKey: stored !== null, rewrites };
}

/** The account's encryption, kept current; undefined for the moment it takes to read. */
export function useEncryption(): EncryptionView | undefined {
  return useLocalQuery(loadEncryptionView, []);
}

/** Whether the account's spaces wait for the key on this device. */
export function needsKey(view: EncryptionView | undefined): boolean {
  return view !== undefined && view.account.state !== "off" && !view.hasKey;
}

/** What a rewrite (crypto/rewrite.ts) works with here: the store, the API, and the background sync. */
export function rewriteContext(store: LocalStore, syncer: Syncer): RewriteContext {
  return {
    store,
    server: {
      allVersions: api.allVersions,
      pushVersions: api.pushVersions,
      spaceFiles: api.spaceFiles,
      downloadStoredFile: api.downloadStoredFile,
      uploadFile: api.uploadFile,
      markSpace: api.markSpace,
      compactSpace: api.compactSpace,
      linkedPages: api.linkedPages,
      finishEncryption: api.finishEncryption,
    },
    sync: async () => {
      await syncer.sync();
      const { kind } = syncer.status();
      if (kind === "offline" || kind === "error") throw new Error(kind);
    },
  };
}
