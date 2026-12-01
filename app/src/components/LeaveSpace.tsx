import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError, api } from "../api/client";
import { useSession } from "../auth/session";
import { t } from "../i18n";
import type { Space } from "../store/spaces";
import { useLocalQuery, useStore, useSyncer } from "../store/useStore";
import { formError } from "./formErrors";
import { spaceName } from "./spaceName";

/**
 * Leaving a shared space: the server takes the account out, and the space goes from this device (and from the
 * account's others with their next pull). Changes in it that haven't reached the server yet would go with it, so it
 * says so, and offers to sync them first, as logging out does.
 */
export function LeaveSpace({ space, onClose }: { space: Space; onClose: () => void }) {
  const store = useStore();
  const syncer = useSyncer();
  const session = useSession();
  const navigate = useNavigate();
  const pending = useLocalQuery((store) => store.pending(space.id), [space.id]);
  const [busy, setBusy] = useState<"sync" | "leave" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const leave = async () => {
    if (!session) return;
    setBusy("leave");
    try {
      await api.removeMember(space.id, session.user.id);
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.code === "last-owner" ? t("leave.lastOwner") : formError(caught).message,
      );
      setBusy(null);
      return;
    }
    await store.forgetSpace(space.id);
    onClose();
    void navigate({ to: "/" });
  };

  const syncAndLeave = async () => {
    setBusy("sync");
    setError(null);
    await syncer.sync();
    if ((await store.pending(space.id)) > 0) {
      setError(t("leave.syncFailed"));
      setBusy(null);
      return;
    }
    await leave();
  };

  return (
    <Modal opened onClose={onClose} title={t("leave.title", { space: spaceName(space) })} centered>
      <Stack gap="md">
        <Text size="sm">{t("leave.text")}</Text>
        {pending !== undefined && pending > 0 && (
          <Alert color="orange" icon={<IconAlertCircle />}>
            {pending === 1 ? t("leave.pendingOne") : t("leave.pending", { count: String(pending) })}
          </Alert>
        )}
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={busy !== null}>
            {t("common.cancel")}
          </Button>
          {pending !== undefined && pending > 0 ? (
            <>
              <Button
                color="red"
                variant="light"
                loading={busy === "leave"}
                disabled={busy === "sync"}
                onClick={() => void leave()}
              >
                {t("leave.anyway")}
              </Button>
              <Button loading={busy === "sync"} disabled={busy === "leave"} onClick={() => void syncAndLeave()}>
                {t("leave.sync")}
              </Button>
            </>
          ) : (
            <Button color="red" loading={busy !== null} disabled={pending === undefined} onClick={() => void leave()}>
              {t("leave.submit")}
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
