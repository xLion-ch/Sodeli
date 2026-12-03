import { Alert, Button, Group, PasswordInput, Stack, Text } from "@mantine/core";
import { IconAlertCircle, IconFingerprint } from "@tabler/icons-react";
import { useState } from "react";
import { api, ApiError } from "../api/client";
import { getPasskey, passkeysSupported } from "../auth/passkeys";
import { t } from "../i18n";
import { formError } from "./formErrors";

/**
 * Asks whoever is at this device to confirm it's them: by the account's password, or a passkey where the browser has
 * one, which the server checks (POST /api/auth/confirm) and then gives the device a fresh confirmation for a while
 * (FreshConfirmation.php).
 */
export function ConfirmIdentity({
  text,
  submit,
  onConfirmed,
}: {
  text: string;
  submit: string;
  onConfirmed: () => void;
}) {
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
        <Text size="sm">{text}</Text>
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
            {submit}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
