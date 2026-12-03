import { Alert, Button, Center, Code, CopyButton, Group, Modal, Stack, Text } from "@mantine/core";
import { IconAlertCircle, IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { formatKey, keyQrText } from "../../crypto/key";
import { readKey } from "../../crypto/keyStore";
import { t } from "../../i18n";
import { useStore } from "../../store/useStore";
import { ConfirmIdentity } from "../ConfirmIdentity";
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

  if (!confirmed) {
    return (
      <ConfirmIdentity
        text={t("encryption.confirmText")}
        submit={t("encryption.confirm")}
        onConfirmed={() => setConfirmed(true)}
      />
    );
  }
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
