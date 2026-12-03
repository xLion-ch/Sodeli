import { Alert, Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { IconAlertCircle, IconServer } from "@tabler/icons-react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { localState } from "../auth/logout";
import { AuthCard } from "../components/AuthCard";
import { desktop } from "../desktop";
import { t } from "../i18n";
import { deleteAllAccounts, localStores } from "../store/db";

const route = getRouteApi("/server");

/** What the device still keeps of the server it leaves, which switching deletes. */
type Leaving = { url: string; server: string; pending: number; encrypted: boolean };

/**
 * "/server", in the desktop app only: which Sodeli server to use, which the app checks before keeping it. Another
 * server than before deletes every account's local store and what localStorage keeps of them, which belonged to the
 * one before: a device logged out by its server keeps them (store/db.ts), and the next account, of the same number
 * on another server, would take them for its own. Where any are left, it asks first.
 */
export function Server() {
  const current = route.useLoaderData();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { url: current.url ?? current.suggestion ?? "" },
  });

  const connect = async (url: string) => {
    if (!desktop) return;
    const result = await desktop.server.set(url);
    if (result.ok) {
      if (result.url !== current.url) await deleteAllAccounts().catch((error: unknown) => console.error(error));
      await navigate({ to: "/" });
    } else if (result.error === "invalid") {
      form.setFieldError("url", t("server.invalid"));
    } else if (result.error === "insecure") {
      form.setFieldError("url", t("server.insecure"));
    } else {
      setError(result.error === "unreachable" ? t("server.unreachableAt") : t("server.notSodeli"));
    }
  };

  const submit = form.onSubmit(async ({ url }) => {
    if (!desktop) return;
    setError(null);
    if (current.url !== null && serverOrigin(url) !== current.url) {
      const stores = await localStores();
      if (stores.length > 0) {
        const states = await Promise.all(stores.map(localState));
        setLeaving({
          url,
          server: new URL(current.url).host,
          pending: states.reduce((sum, state) => sum + state.pending, 0),
          encrypted: states.some((state) => state.encrypted),
        });
        return;
      }
    }
    await connect(url);
  });

  return (
    <AuthCard title={t("server.title")} text={t("server.text")}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <TextInput
            label={t("server.address")}
            placeholder="sodeli.example.ch"
            leftSection={<IconServer size={16} />}
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            data-autofocus
            key={form.key("url")}
            {...form.getInputProps("url")}
          />
          {error && (
            <Alert color="red" icon={<IconAlertCircle />}>
              {error}
            </Alert>
          )}
          <Button type="submit" loading={form.submitting} mt="xs">
            {t("server.connect")}
          </Button>
        </Stack>
      </form>
      <Modal opened={leaving !== null} onClose={() => setLeaving(null)} title={t("server.switchTitle")} centered>
        <Stack gap="md">
          <Text size="sm">{t("server.switchText", { server: leaving?.server ?? "" })}</Text>
          {leaving?.encrypted && <Text size="sm">{t("server.switchEncrypted")}</Text>}
          {(leaving?.pending ?? 0) > 0 && (
            <Text size="sm" fw={500}>
              {leaving?.pending === 1
                ? t("server.switchPendingOne", { server: leaving.server })
                : t("server.switchPending", { count: String(leaving?.pending), server: leaving?.server ?? "" })}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setLeaving(null)} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button
              color="red"
              loading={busy}
              onClick={() => {
                if (!leaving) return;
                setBusy(true);
                void connect(leaving.url).finally(() => {
                  setBusy(false);
                  setLeaving(null);
                });
              }}
            >
              {t("server.switch")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </AuthCard>
  );
}

/**
 * The server an address names, as the desktop app keeps it (electron/server-url.ts, which the page can't import): to
 * tell before connecting whether it's another one. The app's answer decides what's deleted.
 */
function serverOrigin(value: string): string | null {
  const input = value.trim();
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`).origin;
  } catch {
    return null;
  }
}
