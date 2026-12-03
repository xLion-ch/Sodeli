import { Alert, Button, Stack, Text } from "@mantine/core";
import { IconAlertCircle, IconExternalLink, IconFingerprint } from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError } from "../api/client";
import { passkeyHandoff } from "../auth/passkeyLogin";
import { passkeysSupported } from "../auth/passkeys";
import { AuthCard } from "../components/AuthCard";
import { formError } from "../components/formErrors";
import { t } from "../i18n";

const route = getRouteApi("/desktop-login");

/**
 * "/desktop-login?state=…&challenge=…", in the browser, which the desktop app opens: a passkey login on the
 * server's own domain, handed back to the app through a sodeli:// link (electron/handoff.ts).
 */
export function DesktopLogin() {
  const { state, challenge } = route.useSearch();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const valid = /^[\w-]{43}$/.test(state) && /^[\w-]{43}$/.test(challenge);

  const login = async () => {
    setBusy(true);
    setError(null);
    try {
      const code = await passkeyHandoff(challenge);
      if (!code) return;
      const url = `sodeli://auth?${new URLSearchParams({ code, state })}`;
      setLink(url);
      window.location.href = url;
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.code === "passkey-failed"
          ? t("passkeys.failed")
          : formError(caught).message,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t("desktopLogin.title")} text={link ? undefined : t("desktopLogin.text")}>
      {!valid || !passkeysSupported() ? (
        <Alert color="yellow" icon={<IconAlertCircle />}>
          {valid ? t("passkeys.unsupported") : t("desktopLogin.invalid")}
        </Alert>
      ) : link ? (
        <Stack gap="sm">
          <Text size="sm">{t("desktopLogin.done")}</Text>
          {/* A button, not a link: a link's address, with the code, is one right-click from being copied. */}
          <Button
            variant="default"
            leftSection={<IconExternalLink size={16} />}
            onClick={() => (window.location.href = link)}
          >
            {t("desktopLogin.open")}
          </Button>
        </Stack>
      ) : (
        <Stack gap="sm">
          {error && (
            <Alert color="red" icon={<IconAlertCircle />}>
              {error}
            </Alert>
          )}
          <Button leftSection={<IconFingerprint size={18} />} loading={busy} onClick={() => void login()}>
            {t("passkeys.login")}
          </Button>
        </Stack>
      )}
    </AuthCard>
  );
}
