import {
  ActionIcon,
  Alert,
  Button,
  CopyButton,
  Group,
  Loader,
  Modal,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Tooltip,
} from "@mantine/core";
import { isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCalendarEvent, IconCheck, IconCopy, IconPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, ApiError, type CalendarPassword } from "../../api/client";
import { useSession } from "../../auth/session";
import { formError } from "../../components/formErrors";
import { useServerAddress } from "../../components/useServerAddress";
import { t } from "../../i18n";
import { timeAgo } from "../../i18n/time";
import { SettingsSection } from "./SettingsSection";

/**
 * Calendar passwords, with which calendar apps show the databases' calendars by CalDAV: one per device, shown once
 * as it's made, with what to type there, and revocable.
 */
export function CalendarPasswordsSection() {
  const [passwords, setPasswords] = useState<CalendarPassword[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const [adding, setAdding] = useState(false);
  const [made, setMade] = useState<{ name: string; password: string } | null>(null);
  const [revoking, setRevoking] = useState<CalendarPassword | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .calendarPasswords(controller.signal)
      .then(({ passwords }) => {
        setPasswords(passwords);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [loads]);

  return (
    <SettingsSection id="calendarPasswords" title={t("calendarPasswords.title")} text={t("calendarPasswords.text")}>
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {!passwords && !error && <Loader size="sm" />}
      {passwords && passwords.length === 0 && (
        <Text size="sm" c="dimmed">
          {t("calendarPasswords.none")}
        </Text>
      )}
      {passwords && passwords.length > 0 && (
        <Stack gap="sm" data-calendar-passwords>
          {passwords.map((password) => (
            <Group key={password.id} justify="space-between" wrap="nowrap">
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                <ThemeIcon variant="light" color="gray" size="lg">
                  <IconCalendarEvent size={18} />
                </ThemeIcon>
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={500} truncate>
                    {password.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {t("devices.lastSeen", { time: timeAgo(password.lastSeenAt) })}
                  </Text>
                </div>
              </Group>
              <Button variant="subtle" color="red" size="xs" onClick={() => setRevoking(password)}>
                {t("calendarPasswords.revoke")}
              </Button>
            </Group>
          ))}
        </Stack>
      )}
      {made && <MadePassword {...made} />}
      <Group>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
          {t("calendarPasswords.add")}
        </Button>
      </Group>
      <Modal opened={adding} onClose={() => setAdding(false)} title={t("calendarPasswords.add")} centered>
        {adding && (
          <AddPassword
            onAdded={(name, password) => {
              setAdding(false);
              setMade({ name, password });
              setLoads((count) => count + 1);
            }}
          />
        )}
      </Modal>
      <RevokeModal
        password={revoking}
        onClose={() => setRevoking(null)}
        onRevoked={() => {
          setRevoking(null);
          setLoads((count) => count + 1);
        }}
      />
    </SettingsSection>
  );
}

/** The password just made, this once, with the server and the user name that go with it in a calendar app. */
function MadePassword({ name, password }: { name: string; password: string }) {
  const server = useServerAddress();
  const email = useSession()?.user.email ?? "";
  return (
    <Alert color="teal" title={t("calendarPasswords.created", { name })}>
      <Stack gap="xs">
        <Text size="sm">{t("calendarPasswords.createdText")}</Text>
        <CopyField label={t("calendarPasswords.server")} value={server ?? ""} />
        <CopyField label={t("calendarPasswords.user")} value={email} />
        <CopyField label={t("calendarPasswords.password")} value={password} data-calendar-password />
        <Text size="xs" c="dimmed">
          {t("calendarPasswords.howTo")}
        </Text>
      </Stack>
    </Alert>
  );
}

function CopyField({ label, value, ...rest }: { label: string; value: string; "data-calendar-password"?: boolean }) {
  return (
    <TextInput
      {...rest}
      label={label}
      readOnly
      value={value}
      onFocus={(event) => event.currentTarget.select()}
      rightSectionPointerEvents="all"
      rightSection={
        <CopyButton value={value}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? t("common.copied") : t("common.copy")} withArrow>
              <ActionIcon
                variant="subtle"
                color={copied ? "teal" : "gray"}
                aria-label={t("common.copy")}
                onClick={copy}
              >
                {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      }
    />
  );
}

function AddPassword({ onAdded }: { onAdded: (name: string, password: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { name: "", password: "" },
    validate: {
      name: isNotEmpty(t("form.nameMissing")),
      password: isNotEmpty(t("login.passwordMissing")),
    },
  });

  const submit = form.onSubmit(async ({ name, password }) => {
    setError(null);
    try {
      const made = await api.createCalendarPassword(name, password);
      onAdded(made.name, made.password);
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
        <Text size="sm">{t("calendarPasswords.addText")}</Text>
        <TextInput
          label={t("calendarPasswords.name")}
          data-autofocus
          maxLength={100}
          key={form.key("name")}
          {...form.getInputProps("name")}
        />
        <PasswordInput
          label={t("form.password")}
          autoComplete="current-password"
          key={form.key("password")}
          {...form.getInputProps("password")}
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button type="submit" loading={form.submitting}>
            {t("common.continue")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function RevokeModal({
  password,
  onClose,
  onRevoked,
}: {
  password: CalendarPassword | null;
  onClose: () => void;
  onRevoked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revoke = async () => {
    if (!password) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteCalendarPassword(password.id);
      onRevoked();
    } catch (caught) {
      setError(formError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={password !== null} onClose={onClose} title={t("calendarPasswords.revokeTitle")} centered>
      <Stack gap="md">
        <Text size="sm">{t("calendarPasswords.revokeText", { name: password?.name ?? "" })}</Text>
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button color="red" loading={busy} onClick={() => void revoke()}>
            {t("calendarPasswords.revoke")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
