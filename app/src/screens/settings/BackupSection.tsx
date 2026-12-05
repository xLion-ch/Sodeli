import { Alert, Button, Divider, Group, Stack, Text, Title } from "@mantine/core";
import { IconAlertCircle, IconCheck, IconDownload, IconRestore, IconServer } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { api } from "../../api/client";
import { useSession } from "../../auth/session";
import { backUpAccount, restoreAccount } from "../../backup/account";
import { NotABackup } from "../../backup/format";
import { backUpServer } from "../../backup/server";
import { ConfirmationCancelled, useFreshConfirmation } from "../../components/freshConfirmation";
import { formError } from "../../components/formErrors";
import { saveExport } from "../../export/save";
import { t } from "../../i18n";
import { apiServer } from "../../store/apiServer";
import { useStore } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

const accountServer = { ...apiServer, allVersions: api.allVersions };

/**
 * Backups: the account's spaces, made here, and restored here as new spaces; and for the admin, the whole server,
 * which restores onto an empty one (on its setup screen).
 */
export function BackupSection() {
  const store = useStore();
  const session = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"account" | "restore" | "server" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { confirmed, dialog } = useFreshConfirmation();

  const run = async (kind: "account" | "restore" | "server", work: () => Promise<string | null>) => {
    setBusy(kind);
    setMessage(null);
    try {
      const done = await work();
      if (done) setMessage({ ok: true, text: done });
    } catch (error) {
      if (error instanceof ConfirmationCancelled) return;
      setMessage({ ok: false, text: error instanceof NotABackup ? t("backup.notABackup") : formError(error).message });
    } finally {
      setBusy(null);
    }
  };

  const missing = (count: number) => (count > 0 ? t("backup.missing", { count: String(count) }) : null);

  return (
    <SettingsSection id="backup" title={t("backup.title")} text={t("backup.text")}>
      {message && (
        <Alert
          color={message.ok ? "teal" : "red"}
          icon={message.ok ? <IconCheck /> : <IconAlertCircle />}
          data-backup-message
        >
          {message.text}
        </Alert>
      )}
      <Group>
        <Button
          leftSection={<IconDownload size={16} />}
          loading={busy === "account"}
          disabled={busy !== null && busy !== "account"}
          onClick={() =>
            void run("account", async () => {
              const { backup, missing: count } = await backUpAccount(store, accountServer);
              await saveExport(backup);
              return missing(count);
            })
          }
        >
          {t("backup.download")}
        </Button>
        <Button
          variant="default"
          leftSection={<IconRestore size={16} />}
          loading={busy === "restore"}
          disabled={busy !== null && busy !== "restore"}
          onClick={() => input.current?.click()}
        >
          {t("backup.restore")}
        </Button>
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          hidden
          data-restore-input
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            void run("restore", async () => {
              const spaces = await restoreAccount(
                store,
                new Uint8Array(await file.arrayBuffer()),
                t("spaces.personal"),
              );
              return spaces.length === 1
                ? t("backup.restoredOne")
                : t("backup.restored", { count: String(spaces.length) });
            });
          }}
        />
      </Group>
      {session?.user.isAdmin && (
        <>
          <Divider />
          <Stack gap={4}>
            <Title order={5}>{t("backup.serverTitle")}</Title>
            <Text size="sm" c="dimmed">
              {t("backup.serverText")}
            </Text>
          </Stack>
          <Group>
            <Button
              variant="default"
              leftSection={<IconServer size={16} />}
              loading={busy === "server"}
              disabled={busy !== null && busy !== "server"}
              onClick={() =>
                void run("server", async () => {
                  const { backup, missing: count } = await confirmed(backUpServer);
                  await saveExport(backup);
                  return missing(count);
                })
              }
            >
              {t("backup.serverDownload")}
            </Button>
          </Group>
        </>
      )}
      {dialog}
    </SettingsSection>
  );
}
