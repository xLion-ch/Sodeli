import { Alert, Center, Loader } from "@mantine/core";
import { IconDatabaseOff } from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { t } from "../i18n";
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
          setState({ kind: "open", store: opened, syncer });
        },
        () => {
          if (!closed) setState({ kind: "failed" });
        },
      );
    void navigator.storage?.persist?.().catch(() => false);
    return () => {
      closed = true;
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
