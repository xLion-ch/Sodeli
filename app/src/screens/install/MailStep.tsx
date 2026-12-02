import {
  Alert,
  Button,
  Group,
  NumberInput,
  PasswordInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { IconAlertCircle, IconCheck, IconSend } from "@tabler/icons-react";
import { useState } from "react";
import { api, type MailInput } from "../../api/client";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";
import { NO_MAIL } from "./values";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** How the server sends emails, if at all, with a test email to try it. */
export function MailStep({
  code,
  mail,
  onDone,
}: {
  code: string;
  mail: MailInput | null;
  onDone: (mail: MailInput | null) => void;
}) {
  const [enabled, setEnabled] = useState(mail !== null);
  const [values, setValues] = useState(mail ?? NO_MAIL);
  const [to, setTo] = useState("");
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof MailInput>(field: K, value: MailInput[K]) => setValues({ ...values, [field]: value });
  const fromValid = EMAIL.test(values.from.trim());

  const send = async () => {
    setBusy(true);
    try {
      const answer = await api.installMail(code, values, to.trim());
      setTest(
        answer.ok
          ? { ok: true, text: t("install.mail.sent") }
          : { ok: false, text: t("install.mail.failed", { detail: answer.detail }) },
      );
    } catch (caught) {
      setTest({ ok: false, text: formError(caught).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm">
      <Text size="sm">{t("install.mail.text")}</Text>
      <Switch
        label={t("install.mail.enabled")}
        checked={enabled}
        onChange={(event) => setEnabled(event.currentTarget.checked)}
      />
      {enabled && (
        <>
          <TextInput
            type="email"
            label={t("install.mail.from")}
            value={values.from}
            onChange={(event) => set("from", event.currentTarget.value)}
            error={values.from !== "" && !fromValid ? t("form.emailInvalid") : undefined}
          />
          <TextInput
            label={t("install.mail.fromName")}
            value={values.fromName}
            onChange={(event) => set("fromName", event.currentTarget.value)}
          />
          <Group grow align="flex-start" gap="sm">
            <TextInput
              label={t("install.mail.host")}
              description={t("install.mail.hostHint")}
              value={values.host}
              onChange={(event) => set("host", event.currentTarget.value)}
              autoCapitalize="none"
              spellCheck={false}
              style={{ flexGrow: 3 }}
            />
            <NumberInput
              label={t("install.mail.port")}
              description=" "
              value={values.port}
              onChange={(value) => set("port", typeof value === "number" ? value : Number(value) || 0)}
              min={1}
              max={65535}
              hideControls
              style={{ flexGrow: 1 }}
            />
          </Group>
          {values.host !== "" && (
            <>
              <Select
                label={t("install.mail.encryption")}
                value={values.encryption === "" ? "none" : values.encryption}
                onChange={(value) => {
                  const encryption = value === "ssl" ? "ssl" : value === "none" ? "" : "tls";
                  setValues({ ...values, encryption, port: encryption === "ssl" ? 465 : 587 });
                }}
                data={[
                  { value: "tls", label: t("install.mail.tls") },
                  { value: "ssl", label: t("install.mail.ssl") },
                  { value: "none", label: t("install.mail.none") },
                ]}
                allowDeselect={false}
              />
              <TextInput
                label={t("install.mail.username")}
                value={values.username}
                onChange={(event) => set("username", event.currentTarget.value)}
                autoComplete="off"
              />
              <PasswordInput
                label={t("install.mail.password")}
                value={values.password}
                onChange={(event) => set("password", event.currentTarget.value)}
                autoComplete="off"
              />
            </>
          )}
          <Group align="flex-end" gap="sm">
            <TextInput
              type="email"
              label={t("install.mail.to")}
              value={to}
              onChange={(event) => setTo(event.currentTarget.value)}
              style={{ flex: 1, minWidth: 180 }}
            />
            <Button
              variant="default"
              leftSection={<IconSend size={16} />}
              loading={busy}
              disabled={!fromValid || !EMAIL.test(to.trim())}
              onClick={() => void send()}
            >
              {t("install.mail.test")}
            </Button>
          </Group>
          {test && (
            <Alert color={test.ok ? "teal" : "red"} icon={test.ok ? <IconCheck /> : <IconAlertCircle />}>
              {test.text}
            </Alert>
          )}
        </>
      )}
      <Group justify="flex-end" mt="xs">
        <Button
          disabled={enabled && !fromValid}
          onClick={() => onDone(enabled ? { ...values, from: values.from.trim() } : null)}
        >
          {t("common.continue")}
        </Button>
      </Group>
    </Stack>
  );
}
