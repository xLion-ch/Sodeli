import { Alert, Button, Group, Stack, Text, TextInput } from "@mantine/core";
import { IconAlertCircle, IconQrcode } from "@tabler/icons-react";
import { useState } from "react";
import { keyFromQr, parseKey } from "../../crypto/key";
import { takeKey } from "../../crypto/keyStore";
import { t } from "../../i18n";
import { useStore, useSyncer } from "../../store/useStore";
import { QrScanner } from "./QrScanner";
import { useEncryption } from "./useEncryption";

/**
 * The account's key, typed, pasted, or read from another device's QR code (Settings → Encryption → Show key). It's
 * kept once it opens the account's check, and the sync goes on with the account's encrypted spaces.
 */
export function KeyEntry({ onDone }: { onDone: () => void }) {
  const store = useStore();
  const syncer = useSyncer();
  const encryption = useEncryption();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (text: string) => {
    const key = parseKey(text);
    const { salt, check } = encryption?.account ?? { salt: null, check: null };
    if (key === null) return setError(t("encryption.keyMalformed"));
    if (salt === null || check === null) return setError(t("form.failed"));
    setBusy(true);
    setError(null);
    try {
      if (!(await takeKey(store, key, salt, check))) return setError(t("encryption.keyWrong"));
      void syncer.sync();
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="md">
      {scanning ? (
        <QrScanner
          onText={(text) => {
            const key = keyFromQr(text);
            if (key === null) return false;
            setScanning(false);
            setValue(key);
            void submit(key);
            return true;
          }}
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit(value);
          }}
        >
          <Stack gap="sm">
            <TextInput
              label={t("encryption.key")}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              value={value}
              onChange={(event) => setValue(event.currentTarget.value)}
              autoComplete="off"
              spellCheck={false}
              ff="monospace"
              data-autofocus
              data-key-input
            />
            <Group justify="space-between">
              <Button variant="default" leftSection={<IconQrcode size={16} />} onClick={() => setScanning(true)}>
                {t("encryption.scan")}
              </Button>
              <Button type="submit" loading={busy} data-key-submit>
                {t("encryption.unlock")}
              </Button>
            </Group>
          </Stack>
        </form>
      )}
      {scanning && (
        <Button variant="subtle" onClick={() => setScanning(false)}>
          {t("encryption.typeInstead")}
        </Button>
      )}
      {error && (
        <Alert color="red" icon={<IconAlertCircle />} data-key-error>
          {error}
        </Alert>
      )}
      <Text size="xs" c="dimmed">
        {t("encryption.keyLost")}
      </Text>
    </Stack>
  );
}
