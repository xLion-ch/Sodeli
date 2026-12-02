import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import { IconLockOpen, IconLock } from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../../i18n";

/**
 * Asks before something encrypted is shared, which stores it unencrypted on the server (`text` says what), and runs
 * `onConfirm`, which rewrites it and shares it, with its progress.
 */
export function PlainConfirm({
  text,
  onConfirm,
  onCancel,
}: {
  text: string;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Alert color="orange" icon={<IconLockOpen />} title={t("encryption.shareTitle")} data-plain-confirm>
      <Stack gap="sm">
        <Text size="sm">{text}</Text>
        {busy && (
          <Text size="sm" c="dimmed">
            {t("encryption.rewriting")}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" size="xs" disabled={busy} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button
            size="xs"
            color="orange"
            loading={busy}
            onClick={() => {
              setBusy(true);
              void onConfirm().finally(() => setBusy(false));
            }}
            data-plain-continue
          >
            {t("encryption.shareContinue")}
          </Button>
        </Group>
      </Stack>
    </Alert>
  );
}

/** Offers to encrypt again what's no longer shared. */
export function SealAgainOffer({ text, onSeal }: { text: string; onSeal: () => Promise<void> }) {
  const [state, setState] = useState<"offered" | "busy" | "done">("offered");
  if (state === "done") return null;
  return (
    <Alert color="teal" icon={<IconLock />} data-seal-again>
      <Stack gap="sm">
        <Text size="sm">{text}</Text>
        <Group justify="flex-end">
          <Button variant="default" size="xs" disabled={state === "busy"} onClick={() => setState("done")}>
            {t("encryption.sealLater")}
          </Button>
          <Button
            size="xs"
            loading={state === "busy"}
            onClick={() => {
              setState("busy");
              void onSeal().finally(() => setState("done"));
            }}
          >
            {t("encryption.sealAgain")}
          </Button>
        </Group>
      </Stack>
    </Alert>
  );
}
