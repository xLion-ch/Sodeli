import { Modal, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { t } from "../../i18n";
import { KeyEntry } from "./KeyEntry";
import { needsKey, useEncryption } from "./useEncryption";

/** Asks for the account's key, for the encrypted spaces to sync here. */
export function KeyDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title={t("encryption.keyTitle")} centered data-key-dialog>
      <Stack gap="md">
        <Text size="sm">{t("encryption.keyText")}</Text>
        <KeyEntry onDone={onClose} />
      </Stack>
    </Modal>
  );
}

/**
 * After logging in, or whenever the account's encryption is on and this device doesn't have the key: asks for it
 * once as the app opens. Its encrypted spaces wait meanwhile; spaces shared with the account don't. "Later" lets the
 * app be, and the sync status in the sidebar asks again.
 */
export function KeyGate() {
  const encryption = useEncryption();
  const [dismissed, setDismissed] = useState(false);
  return <KeyDialog opened={needsKey(encryption) && !dismissed} onClose={() => setDismissed(true)} />;
}
