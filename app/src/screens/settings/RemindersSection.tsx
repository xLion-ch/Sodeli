import { Alert, Button, Stack, Switch, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { useSession } from "../../auth/session";
import { desktop } from "../../desktop";
import { language, t } from "../../i18n";
import { desktopRemindersOn, setDesktopRemindersOn } from "../../reminders/desktopReminders";
import { disablePush, enablePush, type PushState, pushState } from "../../reminders/push";
import { changeAccountSettings, loadAccountSettings } from "../../store/accountSettings";
import { personalSpace } from "../../store/favorites";
import { loadServerConfig } from "../../store/serverConfig";
import { useLocalQuery, useStore } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

/**
 * Reminders of tasks that fall due, on this device: in a browser as Web Push, once the server sends them (its
 * config.php's reminders_token, and an outside cron); in the desktop app as its own notifications, while it's open.
 * And by email, for the account rather than the device, where the server sends emails too: off unless turned on.
 */
export function RemindersSection() {
  return (
    <SettingsSection id="reminders" title={t("reminders.title")} text={t("reminders.text")}>
      {desktop ? <DesktopReminders /> : <WebReminders />}
      <EmailReminders />
    </SettingsSection>
  );
}

function EmailReminders() {
  const store = useStore();
  const session = useSession();
  const config = useLocalQuery(loadServerConfig, []);
  const settings = useLocalQuery(loadAccountSettings, []);
  // Where the settings go, which the first sync tells: until then, a change would go nowhere.
  const personal = useLocalQuery(personalSpace, []);
  if (!config?.mail || config.reminders === null || !settings) return null;
  return (
    <Switch
      label={t("reminders.email")}
      description={t("reminders.emailText", { email: session?.user.email ?? "" })}
      checked={settings.emailReminders}
      disabled={!personal}
      onChange={(event) =>
        void changeAccountSettings(store, {
          emailReminders: event.currentTarget.checked,
          language: settings.appLanguage ?? language,
        })
      }
    />
  );
}

function DesktopReminders() {
  const store = useStore();
  const [on, setOn] = useState(() => desktopRemindersOn(store.name));
  const [tried, setTried] = useState<"shown" | "unsupported" | null>(null);
  const tryOne = async () => {
    const shown = await desktop!
      .notify({ title: "Sodeli", body: t("reminders.testBody"), path: "/settings" })
      .catch(() => false);
    setTried(shown ? "shown" : "unsupported");
  };
  return (
    <Stack gap="sm" align="flex-start">
      <Switch
        label={t("reminders.desktop")}
        checked={on}
        onChange={(event) => {
          setOn(event.currentTarget.checked);
          setDesktopRemindersOn(store.name, event.currentTarget.checked);
        }}
      />
      <Button variant="default" size="xs" onClick={() => void tryOne()}>
        {t("reminders.test")}
      </Button>
      {tried && (
        <Text size="sm" c="dimmed" data-reminder-test={tried}>
          {tried === "shown" ? t("reminders.testShown") : t("reminders.testUnsupported")}
        </Text>
      )}
    </Stack>
  );
}

function WebReminders() {
  const config = useLocalQuery(loadServerConfig, []);
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void pushState().then(setState);
  }, []);

  if (!config || state === null) return null;
  const publicKey = config.reminders?.publicKey ?? null;
  const toggle = async (on: boolean) => {
    setBusy(true);
    setFailed(false);
    try {
      if (on && publicKey) {
        setState(await enablePush(publicKey));
      } else {
        await disablePush();
        setState("off");
      }
    } catch (error) {
      console.error(error);
      setFailed(true);
      setState(await pushState());
    } finally {
      setBusy(false);
    }
  };

  const hint =
    publicKey === null
      ? t("reminders.unconfigured")
      : state === "unsupported"
        ? t("reminders.unsupported")
        : state === "blocked"
          ? t("reminders.blocked")
          : null;
  return (
    <>
      <Switch
        label={t("reminders.web")}
        checked={state === "on"}
        disabled={busy || publicKey === null || state === "unsupported" || state === "blocked"}
        onChange={(event) => void toggle(event.currentTarget.checked)}
      />
      {hint && (
        <Text size="sm" c="dimmed">
          {hint}
        </Text>
      )}
      {failed && (
        <Alert color="red" withCloseButton onClose={() => setFailed(false)} closeButtonLabel={t("files.dismiss")}>
          {t("reminders.failed")}
        </Alert>
      )}
    </>
  );
}
