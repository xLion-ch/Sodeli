import { Alert, Center, Loader } from "@mantine/core";
import { IconDatabaseOff } from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { t } from "../i18n";
import { rewriteContext } from "../components/encryption/useEncryption";
import { loadKeys } from "../crypto/keyStore";
import { loadRewrites, runRewrites, shareStrayPages, startRewrite } from "../crypto/rewrite";
import { recoverJournals } from "../editor/pageSync";
import { apiServer } from "./apiServer";
import { deleteOtherAccounts } from "./db";
import { LocalStore } from "./store";
import { Syncer } from "./syncer";
import { Versioner } from "./versioner";
import { StoreContext } from "./useStore";

type State = { kind: "opening" } | { kind: "open"; store: LocalStore; syncer: Syncer } | { kind: "failed" };

/**
 * Opens the account's local store for everything inside, syncs it and makes pages' versions in the background, and asks the browser to keep
 * it (persistent storage), so that it isn't evicted when the disk runs low.
 */
export function StoreProvider({ userId, children }: { userId: number; children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: "opening" });

  useEffect(() => {
    let store: LocalStore | null = null;
    let syncer: Syncer | null = null;
    let versioner: Versioner | null = null;
    let stopRewrites: (() => void) | null = null;
    let closed = false;
    deleteOtherAccounts(userId)
      .catch(() => {})
      .then(() => LocalStore.open(userId))
      // Edits a page left unsaved as it was closed or reloaded, before anything shows or syncs.
      .then(async (opened) => {
        await recoverJournals(opened);
        return opened;
      })
      .then(
        (opened) => {
          if (closed) return opened.close();
          store = opened;
          syncer = new Syncer(opened, apiServer);
          syncer.start();
          versioner = new Versioner(opened);
          versioner.start();
          stopRewrites = startRewrites(opened, syncer);
          setState({ kind: "open", store: opened, syncer });
        },
        () => {
          if (!closed) setState({ kind: "failed" });
        },
      );
    void navigator.storage?.persist?.().catch(() => false);
    return () => {
      closed = true;
      stopRewrites?.();
      versioner?.stop();
      syncer?.stop();
      store?.close();
    };
  }, [userId]);

  switch (state.kind) {
    case "opening":
      return (
        <Center h="100dvh">
          <Loader />
        </Center>
      );
    case "failed":
      return (
        <Center h="100dvh" p="md">
          <Alert color="red" icon={<IconDatabaseOff />} title={t("store.failedTitle")} maw={480}>
            {t("store.failed")}
          </Alert>
        </Center>
      );
    case "open":
      return <StoreContext value={state}>{children}</StoreContext>;
  }
}

/**
 * Rewrites in the background (crypto/rewrite.ts): one left unfinished goes on as the app opens and after each sync
 * that went through, a page moved in an encrypted space, out of a plain subtree or into one, is rewritten to match,
 * and a page left sealed under a plain one is shared.
 */
function startRewrites(store: LocalStore, syncer: Syncer): () => void {
  const context = rewriteContext(store, syncer);
  // The keys in memory, for files and versions opened as they arrive (crypto/keyring.ts).
  void loadKeys(store);
  // Then, with none left, pages left sealed under plain ones are shared (crypto/rewrite.ts's strayPages()).
  const resume = () =>
    void loadRewrites(store).then((rewrites) => {
      if (rewrites.length > 0)
        void runRewrites(context)
          .then(() => shareStrayPages(context))
          .catch(() => {});
      else void shareStrayPages(context).catch(() => {});
    });
  resume();
  let last = syncer.status().kind;
  const stopSync = syncer.subscribe(() => {
    const { kind } = syncer.status();
    if (kind === "synced" && last !== "synced") resume();
    last = kind;
  });
  const stopMoves = store.onMove((space, pages) => {
    void (async () => {
      const known = (await store.spaces()).find((candidate) => candidate.id === space);
      if (!known?.encrypted || (await loadKeys(store)) === null) return;
      for (const page of pages) {
        const record = await store.get(space, page);
        const parent =
          typeof record?.fields.parent === "string" ? await store.get(space, record.fields.parent) : undefined;
        const plain =
          parent?.fields.plain !== undefined && parent.fields.plain !== null && parent.fields.plain !== false;
        await startRewrite(context, { kind: plain ? "share-page" : "seal-page", space, page }).catch(() => {});
      }
    })();
  });
  return () => {
    stopSync();
    stopMoves();
  };
}
