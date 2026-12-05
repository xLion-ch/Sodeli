import { Alert, Badge, Button, Group, List, Loader, Modal, Progress, Stack, Text, TextInput } from "@mantine/core";
import { IconAlertCircle, IconAlertTriangle, IconDownload, IconLock } from "@tabler/icons-react";
import { useState } from "react";
import { api, type EncryptionState } from "../../api/client";
import { KeyDialog } from "../../components/encryption/KeyDialog";
import { KeyShown, ShowKeyDialog } from "../../components/encryption/ShowKeyDialog";
import { rewriteContext, useEncryption } from "../../components/encryption/useEncryption";
import { formError } from "../../components/formErrors";
import { deriveKeys, makeCheck, newSalt } from "../../crypto/cipher";
import { formatKey, generateKey, parseKey } from "../../crypto/key";
import { keepAccountEncryption, keepKey, toAccountEncryption } from "../../crypto/keyStore";
import { isRewriting, type RewriteProgress, runRewrites, startRewrite } from "../../crypto/rewrite";
import { saveFile } from "../../export/save";
import { t } from "../../i18n";
import type { TextId } from "../../i18n/texts";
import { useStore, useSyncer } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

type Dialog = "on" | "off" | "reset" | "show" | "key" | null;

/**
 * Encryption: on or off, with what it means said plainly; the key shown again for another device;
 * the key asked for on a device that doesn't have it, or, lost, a new start; and a rewrite's progress while one runs.
 */
export function EncryptionSection() {
  const store = useStore();
  const syncer = useSyncer();
  const encryption = useEncryption();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => setDialog(null);

  if (!encryption) return null;
  const { account, hasKey, rewrites } = encryption;
  const context = rewriteContext(store, syncer);

  /** Keeps what the server answered, and runs the job in the background. */
  const begin = (state: EncryptionState, job: Parameters<typeof startRewrite>[1]) =>
    keepAccountEncryption(store, toAccountEncryption(state)).then(() => {
      void startRewrite(context, job).catch(() => {});
    });

  return (
    <SettingsSection id="encryption" title={t("encryption.title")} text={t("encryption.text")}>
      <Group justify="space-between">
        <Badge color={account.state === "off" ? "gray" : "teal"} variant="light" data-encryption-state={account.state}>
          {t(`encryption.state.${account.state}` as TextId)}
        </Badge>
        <Group gap="xs">
          {account.state === "off" && (
            <Button size="xs" leftSection={<IconLock size={14} />} onClick={() => setDialog("on")}>
              {t("encryption.turnOn")}
            </Button>
          )}
          {account.state !== "off" && hasKey && (
            <Button size="xs" variant="default" onClick={() => setDialog("show")}>
              {t("encryption.showKey")}
            </Button>
          )}
          {account.state !== "off" && !hasKey && (
            <Button size="xs" onClick={() => setDialog("key")}>
              {t("encryption.enterKey")}
            </Button>
          )}
          {(account.state === "on" || account.state === "enabling") && hasKey && (
            <Button size="xs" variant="subtle" color="red" onClick={() => setDialog("off")}>
              {t("encryption.turnOff")}
            </Button>
          )}
          {account.state !== "off" && !hasKey && (
            <Button size="xs" variant="subtle" color="red" onClick={() => setDialog("reset")}>
              {t("encryption.reset")}
            </Button>
          )}
        </Group>
      </Group>

      {rewrites[0] && (
        <RewriteStatus progress={rewrites[0]} onRetry={() => void runRewrites(context).catch(() => {})} />
      )}
      {account.state !== "off" &&
        rewrites.length === 0 &&
        (account.state === "enabling" || account.state === "disabling") &&
        hasKey && (
          <Button
            size="xs"
            variant="default"
            onClick={() => void startRewrite(context, { kind: account.state === "enabling" ? "enable" : "disable" })}
          >
            {t("encryption.retry")}
          </Button>
        )}
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      <Limits />

      <Modal opened={dialog === "on"} onClose={close} title={t("encryption.turnOn")} centered size="md">
        {dialog === "on" && (
          <NewKeyFlow
            warning={t("encryption.turnOnText")}
            submit={t("encryption.encrypt")}
            onKey={async (key) => {
              const salt = newSalt();
              const keys = await deriveKeys(key, salt);
              const check = await makeCheck(keys);
              const state = await api.startEncryption(salt, check);
              await keepKey(store, key, salt, check, keys);
              await begin(state, { kind: "enable" });
              close();
            }}
          />
        )}
      </Modal>
      <Modal opened={dialog === "reset"} onClose={close} title={t("encryption.reset")} centered size="md">
        {dialog === "reset" && (
          <NewKeyFlow
            warning={t("encryption.resetText")}
            danger
            submit={t("encryption.resetSubmit")}
            onKey={async (key) => {
              const salt = newSalt();
              const keys = await deriveKeys(key, salt);
              const check = await makeCheck(keys);
              const state = await api.resetEncryption(salt, check);
              await keepKey(store, key, salt, check, keys);
              // Every space starts over from what this device has, rewritten with the new key.
              for (const space of await store.spaces()) if (space.encrypted) await store.restart(space.id);
              await begin(state, { kind: "enable" });
              close();
            }}
          />
        )}
      </Modal>
      <Modal opened={dialog === "off"} onClose={close} title={t("encryption.turnOff")} centered>
        <Stack gap="md">
          <Text size="sm">{t("encryption.turnOffText")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button
              color="red"
              data-encryption-off
              onClick={() => {
                setError(null);
                api
                  .disableEncryption()
                  .then((state) => begin(state, { kind: "disable" }))
                  .catch((caught: unknown) => setError(formError(caught).message))
                  .finally(close);
              }}
            >
              {t("encryption.turnOff")}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <ShowKeyDialog opened={dialog === "show"} onClose={close} />
      <KeyDialog opened={dialog === "key"} onClose={close} />
    </SettingsSection>
  );
}

/** A rewrite under way, or stopped: which step, how far, and why it stopped. */
function RewriteStatus({ progress, onRetry }: { progress: RewriteProgress; onRetry: () => void }) {
  const spaces = progress.spaces?.length ?? 0;
  const label = t(`encryption.job.${progress.job.kind}` as TextId);
  const step = t(`encryption.step.${progress.step}` as TextId);
  return (
    <Stack gap={6} data-rewrite={progress.step}>
      <Group gap="xs">
        {progress.error === null && isRewriting() && <Loader size="xs" />}
        <Text size="sm">
          {label}
          {spaces > 1
            ? ` (${t("encryption.spaceOf", { index: String(progress.space + 1), count: String(spaces) })})`
            : ""}
          {" · "}
          {step}
        </Text>
      </Group>
      <Progress value={spaces === 0 ? 0 : ((progress.space + stepShare(progress.step)) / spaces) * 100} size="sm" />
      {progress.error !== null && (
        <Alert color="orange" icon={<IconAlertTriangle />}>
          <Stack gap="xs">
            <Text size="sm">{t("encryption.stopped")}</Text>
            <Group>
              <Button size="xs" variant="default" onClick={onRetry}>
                {t("encryption.retry")}
              </Button>
            </Group>
          </Stack>
        </Alert>
      )}
    </Stack>
  );
}

const STEP_SHARE: Record<RewriteProgress["step"], number> = {
  prepare: 0,
  pull: 0.05,
  records: 0.1,
  push: 0.4,
  versions: 0.6,
  files: 0.75,
  compact: 0.95,
  finish: 1,
};

function stepShare(step: RewriteProgress["step"]): number {
  return STEP_SHARE[step];
}

/** What encryption does and doesn't do, said plainly. */
function Limits() {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        {t("encryption.limitsTitle")}
      </Text>
      <List size="sm" spacing={4}>
        <List.Item>{t("encryption.limitWhat")}</List.Item>
        <List.Item>{t("encryption.limitShared")}</List.Item>
        <List.Item>{t("encryption.limitLost")}</List.Item>
        <List.Item>{t("encryption.limitShape")}</List.Item>
        <List.Item>{t("encryption.limitWeb")}</List.Item>
        <List.Item>{t("encryption.limitDevices")}</List.Item>
        <List.Item>{t("encryption.limitBackups")}</List.Item>
      </List>
    </Stack>
  );
}

/**
 * A new key: made here, shown to save (copied, written down, or downloaded), then pasted back, which proves it was
 * saved, before anything is encrypted with it.
 */
function NewKeyFlow({
  warning,
  submit,
  danger,
  onKey,
}: {
  warning: string;
  submit: string;
  danger?: boolean;
  onKey: (key: string) => Promise<void>;
}) {
  const [key] = useState(generateKey);
  const [step, setStep] = useState<"save" | "confirm">("save");
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (step === "save") {
    return (
      <Stack gap="md">
        <Alert color={danger ? "red" : "orange"} icon={<IconAlertTriangle />}>
          {warning}
        </Alert>
        <Text size="sm">{t("encryption.saveKey")}</Text>
        <KeyShown keyText={key} />
        <Group justify="space-between">
          <Button
            variant="default"
            leftSection={<IconDownload size={16} />}
            onClick={() =>
              void saveFile(
                "sodeli-key.txt",
                new Blob([`${t("encryption.keyFileText")}\n\n${formatKey(key)}\n`], { type: "text/plain" }),
              )
            }
          >
            {t("encryption.download")}
          </Button>
          <Button onClick={() => setStep("confirm")} data-key-saved>
            {t("encryption.saved")}
          </Button>
        </Group>
      </Stack>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (parseKey(pasted) !== key) return setError(t("encryption.keyMismatch"));
        setBusy(true);
        setError(null);
        onKey(key)
          .catch((caught: unknown) => setError(formError(caught).message))
          .finally(() => setBusy(false));
      }}
    >
      <Stack gap="md">
        <Text size="sm">{t("encryption.pasteKey")}</Text>
        <TextInput
          label={t("encryption.key")}
          value={pasted}
          onChange={(event) => setPasted(event.currentTarget.value)}
          autoComplete="off"
          spellCheck={false}
          ff="monospace"
          data-autofocus
          data-key-confirm
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="space-between">
          <Button variant="default" onClick={() => setStep("save")}>
            {t("encryption.back")}
          </Button>
          <Button type="submit" color={danger ? "red" : undefined} loading={busy} data-encrypt>
            {submit}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
