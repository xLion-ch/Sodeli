import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";
import { useState } from "react";
import { closeLogoutQuestion, logout, syncAndLogout, useLogoutQuestion } from "../auth/logout";
import { t } from "../i18n";

/**
 * Asks before a logout deletes changes that haven't reached the server: sync them first, or log out anyway and lose
 * them. Rendered once, at the root.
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

  return (
    <Modal opened={question !== null} onClose={close} title={t("logout.pendingTitle")} centered>
      <Stack gap="md">
        <Text size="sm">
          {question?.pending === 1
            ? t("logout.pendingOne")
            : t("logout.pending", { count: String(question?.pending ?? 0) })}
        </Text>
        {failed && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {t("logout.syncFailed")}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={close} disabled={busy !== null}>
            {t("common.cancel")}
          </Button>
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
        </Group>
      </Stack>
    </Modal>
  );
}
