import {
  Alert,
  Badge,
  Button,
  Code,
  CopyButton,
  Group,
  Loader,
  Modal,
  PasswordInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, ApiError, type TwoFactorStatus } from "../../api/client";
import { getSession, setSession } from "../../auth/session";
import { formError } from "../../components/formErrors";
import { QrCode } from "../../components/QrCode";
import { t } from "../../i18n";
import { SettingsSection } from "./SettingsSection";

type Dialog = "enable" | "disable" | "codes" | null;

/** Two-factor login: an OTP from an authenticator app after the password, with recovery codes for a lost app. */
export function TwoFactorSection() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .twoFactor(controller.signal)
      .then((status) => {
        setStatus(status);
        setError(null);
        const session = getSession();
        if (session && session.user.twoFactor !== status.enabled) {
          setSession({ ...session, user: { ...session.user, twoFactor: status.enabled } });
        }
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [loads]);

  const close = () => {
    setDialog(null);
    setLoads((count) => count + 1);
  };

  return (
    <SettingsSection id="twoFactor" title={t("twoFactor.title")} text={t("twoFactor.text")}>
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {!status && !error && <Loader size="sm" />}
      {status && (
        <Group justify="space-between">
          <Group gap="sm">
            <Badge color={status.enabled ? "teal" : "gray"} variant="light">
              {status.enabled ? t("twoFactor.on") : t("twoFactor.off")}
            </Badge>
            {status.enabled && (
              <Text size="sm" c={status.recoveryCodesLeft < 3 ? "red" : "dimmed"}>
                {t("twoFactor.codesLeft", { count: status.recoveryCodesLeft })}
              </Text>
            )}
          </Group>
          {status.enabled ? (
            <Group gap="xs">
              <Button variant="default" size="xs" onClick={() => setDialog("codes")}>
                {t("twoFactor.newCodes")}
              </Button>
              <Button variant="subtle" color="red" size="xs" onClick={() => setDialog("disable")}>
                {t("twoFactor.turnOff")}
              </Button>
            </Group>
          ) : (
            <Button size="xs" onClick={() => setDialog("enable")}>
              {t("twoFactor.turnOn")}
            </Button>
          )}
        </Group>
      )}

      <Modal opened={dialog === "enable"} onClose={close} title={t("twoFactor.title")} centered size="md">
        {dialog === "enable" && <EnableFlow onDone={close} />}
      </Modal>
      <Modal opened={dialog === "disable"} onClose={close} title={t("twoFactor.title")} centered>
        {dialog === "disable" && (
          <PasswordStep
            text={t("twoFactor.turnOffText")}
            submitLabel={t("twoFactor.turnOff")}
            danger
            onPassword={async (password) => {
              await api.twoFactorDisable(password);
              close();
            }}
          />
        )}
      </Modal>
      <Modal opened={dialog === "codes"} onClose={close} title={t("twoFactor.newCodes")} centered>
        {dialog === "codes" && <NewCodesFlow onDone={close} />}
      </Modal>
    </SettingsSection>
  );
}

/** Password, then the app's QR code and a code from it, then the recovery codes. */
function EnableFlow({ onDone }: { onDone: () => void }) {
  const [secret, setSecret] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);

  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  if (secret) return <ScanStep secret={secret} onEnabled={setCodes} />;
  return (
    <PasswordStep
      text={t("twoFactor.passwordFirst")}
      submitLabel={t("common.continue")}
      onPassword={async (password) => setSecret(await api.twoFactorSetup(password))}
    />
  );
}

function NewCodesFlow({ onDone }: { onDone: () => void }) {
  const [codes, setCodes] = useState<string[] | null>(null);

  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  return (
    <PasswordStep
      text={t("twoFactor.newCodesText")}
      submitLabel={t("twoFactor.newCodes")}
      onPassword={async (password) => setCodes((await api.recoveryCodes(password)).recoveryCodes)}
    />
  );
}

function PasswordStep({
  text,
  submitLabel,
  danger,
  onPassword,
}: {
  text: string;
  submitLabel: string;
  danger?: boolean;
  onPassword: (password: string) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { password: "" },
    validate: { password: isNotEmpty(t("login.passwordMissing")) },
  });

  const submit = form.onSubmit(async ({ password }) => {
    setError(null);
    try {
      await onPassword(password);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-password") {
        form.setFieldError("password", t("twoFactor.passwordWrong"));
      } else {
        setError(formError(caught).message);
      }
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <Text size="sm">{text}</Text>
        <PasswordInput
          label={t("form.password")}
          autoComplete="current-password"
          data-autofocus
          key={form.key("password")}
          {...form.getInputProps("password")}
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button type="submit" color={danger ? "red" : undefined} loading={form.submitting}>
            {submitLabel}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function ScanStep({
  secret,
  onEnabled,
}: {
  secret: { secret: string; uri: string };
  onEnabled: (codes: string[]) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { code: "" },
    validate: { code: isNotEmpty(t("login.codeMissing")) },
  });

  const submit = form.onSubmit(async ({ code }) => {
    setError(null);
    try {
      onEnabled((await api.twoFactorEnable(code)).recoveryCodes);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-code") {
        form.setFieldError("code", t("login.codeWrong"));
      } else {
        setError(formError(caught).message);
      }
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <Text size="sm">{t("twoFactor.scan")}</Text>
        <Group justify="center">
          <QrCode value={secret.uri} label={t("twoFactor.qrLabel")} />
        </Group>
        <Text size="xs" c="dimmed" ta="center">
          {t("twoFactor.manual")}
          <br />
          <Code>{secret.secret.replace(/(.{4})/g, "$1 ").trim()}</Code>
        </Text>
        <TextInput
          label={t("twoFactor.codeFromApp")}
          autoComplete="one-time-code"
          inputMode="numeric"
          data-autofocus
          key={form.key("code")}
          {...form.getInputProps("code")}
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button type="submit" loading={form.submitting}>
            {t("twoFactor.turnOn")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <Stack gap="md">
      <Text size="sm">{t("twoFactor.codesText")}</Text>
      <SimpleGrid cols={2} spacing="xs">
        {codes.map((code) => (
          <Code key={code} ta="center" fz="sm">
            {code}
          </Code>
        ))}
      </SimpleGrid>
      <Group justify="space-between">
        <CopyButton value={codes.join("\n")}>
          {({ copied, copy }) => (
            <Button
              variant="default"
              leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              onClick={copy}
            >
              {copied ? t("common.copied") : t("common.copy")}
            </Button>
          )}
        </CopyButton>
        <Button onClick={onDone}>{t("twoFactor.codesSaved")}</Button>
      </Group>
    </Stack>
  );
}
