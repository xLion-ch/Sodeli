import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";
import { useState } from "react";
import { closeLogoutQuestion, logout, syncAndLogout, useLogoutQuestion } from "../auth/logout";
import { t } from "../i18n";

/**
 * Asks before every logout, which deletes the account's data from this device: its pages, what the device remembers
 * of it, and its encryption key where it has one. Where changes haven't reached the server, it offers to sync them
 * first, or to log out anyway and lose them. Rendered once, at the root.
 */
export function LogoutModal() {
  const question = useLogoutQuestion();
  const [busy, setBusy] = useState<"sync" | "logout" | null>(null);
  const [failed, setFailed] = useState(false);

  const close = () => {
    setFailed(false);
    closeLogoutQuestion();
  };

  const sync = async () => {
    setBusy("sync");
    setFailed(false);
    try {
      await syncAndLogout();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const anyway = async () => {
    setBusy("logout");
    await logout();
    setBusy(null);
    setFailed(false);
  };

  const pending = question?.pending ?? 0;

  return (
    <Modal
      opened={question !== null}
      onClose={close}
      title={pending > 0 ? t("logout.pendingTitle") : t("logout.title")}
      centered
    >
      <Stack gap="md">
        <Text size="sm">{t("logout.text")}</Text>
        {question?.encrypted && <Text size="sm">{t("logout.encrypted")}</Text>}
        {pending > 0 && (
          <Text size="sm" fw={500}>
            {pending === 1 ? t("logout.pendingOne") : t("logout.pending", { count: String(pending) })}
          </Text>
        )}
        {failed && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {t("logout.syncFailed")}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={close} disabled={busy !== null}>
            {t("common.cancel")}
          </Button>
          {pending > 0 ? (
            <>
              <Button
                color="red"
                variant="light"
                loading={busy === "logout"}
                disabled={busy === "sync"}
                onClick={() => void anyway()}
              >
                {t("logout.anyway")}
              </Button>
              <Button loading={busy === "sync"} disabled={busy === "logout"} onClick={() => void sync()}>
                {t("logout.sync")}
              </Button>
            </>
          ) : (
            <Button color="red" loading={busy === "logout"} onClick={() => void anyway()}>
              {t("auth.logout")}
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
