import { Alert, Button, Center, Code, CopyButton, Group, Modal, PasswordInput, Stack, Text } from "@mantine/core";
import { IconAlertCircle, IconCheck, IconCopy, IconFingerprint } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, ApiError } from "../../api/client";
import { getPasskey, passkeysSupported } from "../../auth/passkeys";
import { formatKey, keyQrText } from "../../crypto/key";
import { readKey } from "../../crypto/keyStore";
import { t } from "../../i18n";
import { useStore } from "../../store/useStore";
import { formError } from "../formErrors";
import { QrCode } from "../QrCode";

/**
 * Shows the account's key, as text and as a QR code another device scans, once whoever is at this device confirmed
 * it's them: by the account's password, or a passkey. Nothing is sent to the server but that confirmation. The key
 * shows until the dialog is closed.
 */
export function ShowKeyDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title={t("encryption.showKey")} centered data-show-key>
      {opened && <ShowKey />}
    </Modal>
  );
}

function ShowKey() {
  const store = useStore();
  const [confirmed, setConfirmed] = useState(false);
  const [key, setKey] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!confirmed) return;
    let current = true;
    void readKey(store).then((read) => {
      if (current) setKey(read);
    });
    return () => {
      current = false;
    };
  }, [confirmed, store]);

  if (!confirmed) return <Confirm onConfirmed={() => setConfirmed(true)} />;
  if (key === undefined) return null;
  if (key === null) {
    return (
      <Alert color="orange" icon={<IconAlertCircle />}>
        {t("encryption.keyUnreadable")}
      </Alert>
    );
  }
  return <KeyShown keyText={key} />;
}

/** The key as text, to copy or write down, and as a QR code. */
export function KeyShown({ keyText }: { keyText: string }) {
  const formatted = formatKey(keyText);
  return (
    <Stack gap="md">
      <Center>
        <QrCode value={keyQrText(keyText)} size={200} label={t("encryption.qrLabel")} />
      </Center>
      <Group justify="center" gap="xs" wrap="nowrap">
        <Code fz="md" data-key-text>
          {formatted}
        </Code>
        <CopyButton value={formatted}>
          {({ copied, copy }) => (
            <Button
              size="xs"
              variant="default"
              leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              onClick={copy}
            >
              {copied ? t("encryption.copied") : t("encryption.copy")}
            </Button>
          )}
        </CopyButton>
      </Group>
      <Text size="sm" c="dimmed">
        {t("encryption.showKeyWarning")}
      </Text>
    </Stack>
  );
}

/** The password, or a passkey where the browser has one, that the server confirms (POST /api/auth/confirm). */
function Confirm({ onConfirmed }: { onConfirmed: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const attempt = async (confirm: () => Promise<boolean>) => {
    setBusy(true);
    setError(null);
    try {
      if (await confirm()) onConfirmed();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-password") setError(t("twoFactor.passwordWrong"));
      else if (caught instanceof ApiError && caught.code === "passkey-failed") setError(t("encryption.passkeyFailed"));
      else setError(formError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void attempt(async () => {
          await api.confirmPassword(password);
          return true;
        });
      }}
    >
      <Stack gap="md">
        <Text size="sm">{t("encryption.confirmText")}</Text>
        <PasswordInput
          label={t("form.password")}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
          data-autofocus
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="space-between">
          {passkeysSupported() ? (
            <Button
              variant="default"
              leftSection={<IconFingerprint size={16} />}
              disabled={busy}
              onClick={() =>
                void attempt(async () => {
                  const { challenge, options } = await api.confirmOptions();
                  const credential = await getPasskey(options);
                  if (credential === null) return false;
                  await api.confirmPasskey({ challenge, credential });
                  return true;
                })
              }
            >
              {t("encryption.confirmPasskey")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" loading={busy} disabled={password === ""}>
            {t("encryption.confirm")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
