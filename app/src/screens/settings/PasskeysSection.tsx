import { Alert, Button, Group, Loader, Modal, PasswordInput, Stack, Text, TextInput, ThemeIcon } from "@mantine/core";
import { isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconFingerprint, IconKey } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, ApiError, type Passkey } from "../../api/client";
import { thisDeviceName } from "../../auth/device";
import { createPasskey, isDesktopApp, passkeysSupported } from "../../auth/passkeys";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";
import { timeAgo } from "../../i18n/time";
import { SettingsSection } from "./SettingsSection";

/** Passkeys log in without a password, with a fingerprint, a face or a device's PIN. */
export function PasskeysSection() {
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .passkeys(controller.signal)
      .then(({ passkeys }) => {
        setPasskeys(passkeys);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [loads]);

  const remove = async (id: number) => {
    setError(null);
    try {
      await api.deletePasskey(id);
    } catch (caught) {
      setError(formError(caught).message);
    }
    setLoads((count) => count + 1);
  };

  return (
    <SettingsSection id="passkeys" title={t("passkeys.title")} text={t("passkeys.text")}>
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {!passkeys && !error && <Loader size="sm" />}
      {passkeys && passkeys.length === 0 && (
        <Text size="sm" c="dimmed">
          {t("passkeys.none")}
        </Text>
      )}
      {passkeys && passkeys.length > 0 && (
        <Stack gap="sm">
          {passkeys.map((passkey) => (
            <Group key={passkey.id} justify="space-between" wrap="nowrap">
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                <ThemeIcon variant="light" color="gray" size="lg">
                  <IconKey size={18} />
                </ThemeIcon>
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={500} truncate>
                    {passkey.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {passkey.lastUsedAt
                      ? t("passkeys.lastUsed", { time: timeAgo(passkey.lastUsedAt) })
                      : t("passkeys.added", { time: timeAgo(passkey.createdAt) })}
                  </Text>
                </div>
              </Group>
              <Button variant="subtle" color="red" size="xs" onClick={() => void remove(passkey.id)}>
                {t("passkeys.remove")}
              </Button>
            </Group>
          ))}
        </Stack>
      )}
      {passkeysSupported() ? (
        <Group>
          <Button leftSection={<IconFingerprint size={16} />} onClick={() => setAdding(true)}>
            {t("passkeys.add")}
          </Button>
        </Group>
      ) : (
        <Text size="sm" c="dimmed">
          {isDesktopApp() ? t("passkeys.inBrowser") : t("passkeys.unsupported")}
        </Text>
      )}
      <Modal opened={adding} onClose={() => setAdding(false)} title={t("passkeys.add")} centered>
        {adding && (
          <AddPasskey
            onAdded={() => {
              setAdding(false);
              setLoads((count) => count + 1);
            }}
          />
        )}
      </Modal>
    </SettingsSection>
  );
}

function AddPasskey({ onAdded }: { onAdded: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { name: thisDeviceName(), password: "" },
    validate: {
      name: isNotEmpty(t("form.nameMissing")),
      password: isNotEmpty(t("login.passwordMissing")),
    },
  });

  const submit = form.onSubmit(async ({ name, password }) => {
    setError(null);
    try {
      const { challenge, options } = await api.passkeyOptions(password);
      const credential = await createPasskey(options);
      if (!credential) return;
      await api.addPasskey({ challenge, name, credential });
      onAdded();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-password") {
        form.setFieldError("password", t("twoFactor.passwordWrong"));
      } else if (caught instanceof ApiError && caught.code === "passkey-failed") {
        setError(t("passkeys.failed"));
      } else if (caught instanceof DOMException && caught.name === "InvalidStateError") {
        setError(t("passkeys.exists"));
      } else {
        setError(formError(caught).message);
      }
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <Text size="sm">{t("passkeys.addText")}</Text>
        <TextInput label={t("passkeys.name")} key={form.key("name")} {...form.getInputProps("name")} />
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
          <Button type="submit" loading={form.submitting}>
            {t("common.continue")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
