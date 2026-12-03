import { Alert, Anchor, Button, Divider, Group, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { isEmail, isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconFingerprint } from "@tabler/icons-react";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api, ApiError, type LoggedIn } from "../api/client";
import { thisDeviceName } from "../auth/device";
import { passkeyLogin } from "../auth/passkeyLogin";
import { passkeysSupported } from "../auth/passkeys";
import { setSession } from "../auth/session";
import { desktop } from "../desktop";
import { AuthCard } from "../components/AuthCard";
import { formError } from "../components/formErrors";
import { t } from "../i18n";

const route = getRouteApi("/login");

/** "/login": email and password, then a code if the account has two-factor login, which log this device in. */
export function Login() {
  const navigate = useNavigate();
  const [ticket, setTicket] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loggedIn = async (session: LoggedIn) => {
    setSession(session);
    await navigate({ to: "/" });
  };

  if (ticket) {
    return (
      <CodeStep
        ticket={ticket}
        onLoggedIn={loggedIn}
        onRestart={(message) => {
          setTicket(null);
          setNotice(message);
        }}
      />
    );
  }
  return <PasswordStep notice={notice} onTicket={setTicket} onLoggedIn={loggedIn} />;
}

function PasswordStep({
  notice,
  onTicket,
  onLoggedIn,
}: {
  notice: string | null;
  onTicket: (ticket: string) => void;
  onLoggedIn: (session: LoggedIn) => Promise<void>;
}) {
  const server = route.useLoaderData();
  const [error, setError] = useState<string | null>(notice);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { email: "", password: "" },
    validate: {
      email: isEmail(t("form.emailInvalid")),
      password: isNotEmpty(t("login.passwordMissing")),
    },
  });

  const submit = form.onSubmit(async (values) => {
    setError(null);
    try {
      const step = await api.login({ ...values, deviceName: thisDeviceName() });
      if ("ticket" in step) onTicket(step.ticket);
      else await onLoggedIn(step);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-credentials") {
        setError(t("login.wrong"));
      } else {
        const problem = formError(caught);
        if ("field" in problem) form.setFieldError(problem.field, problem.message);
        else setError(problem.message);
      }
    }
  });

  return (
    <AuthCard title={t("login.title")}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          {server && (
            <Group gap="xs" justify="space-between" wrap="nowrap">
              <Text size="sm" c="dimmed" truncate>
                {t("login.server", { server: new URL(server).host })}
              </Text>
              <Anchor component={Link} to="/server" size="sm">
                {t("login.changeServer")}
              </Anchor>
            </Group>
          )}
          <TextInput
            label={t("form.email")}
            type="email"
            autoComplete="username"
            data-autofocus
            key={form.key("email")}
            {...form.getInputProps("email")}
          />
          <PasswordInput
            label={t("form.password")}
            autoComplete="current-password"
            key={form.key("password")}
            {...form.getInputProps("password")}
          />
          <Anchor component={Link} to="/reset" size="sm" ta="right">
            {t("login.forgot")}
          </Anchor>
          {error && (
            <Alert color="red" icon={<IconAlertCircle />}>
              {error}
            </Alert>
          )}
          <Button type="submit" loading={form.submitting} mt="xs">
            {t("login.submit")}
          </Button>
          {passkeysSupported() && (
            <>
              <Divider label={t("login.or")} labelPosition="center" />
              <PasskeyButton label={t("passkeys.login")} onLoggedIn={onLoggedIn} onError={setError} />
            </>
          )}
          {desktop && (
            <>
              <Divider label={t("login.or")} labelPosition="center" />
              <BrowserPasskeyButton onLoggedIn={onLoggedIn} onError={setError} />
            </>
          )}
        </Stack>
      </form>
    </AuthCard>
  );
}

/** Logs in with a passkey, on its own or, given a ticket, as the second step. */
function PasskeyButton({
  label,
  ticket,
  onLoggedIn,
  onError,
  onTicketInvalid,
}: {
  label: string;
  ticket?: string;
  onLoggedIn: (session: LoggedIn) => Promise<void>;
  onError: (message: string | null) => void;
  onTicketInvalid?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  const login = async () => {
    setBusy(true);
    onError(null);
    try {
      const session = await passkeyLogin(ticket);
      if (session) await onLoggedIn(session);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "ticket-invalid" && onTicketInvalid) onTicketInvalid();
      else if (caught instanceof ApiError && caught.code === "passkey-failed") onError(t("passkeys.failed"));
      else onError(formError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="default" leftSection={<IconFingerprint size={18} />} loading={busy} onClick={() => void login()}>
      {label}
    </Button>
  );
}

/**
 * The desktop app's passkey login, in the system browser on the server's own page, which hands it back to the app
 * (electron/handoff.ts).
 */
function BrowserPasskeyButton({
  onLoggedIn,
  onError,
}: {
  onLoggedIn: (session: LoggedIn) => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const [waiting, setWaiting] = useState(false);

  useEffect(
    () =>
      desktop?.auth.onHandoff(({ code, verifier }) => {
        api
          .handoff({ code, verifier, deviceName: thisDeviceName() })
          .then(onLoggedIn)
          .catch((caught: unknown) => {
            setWaiting(false);
            onError(
              caught instanceof ApiError && caught.code === "handoff-invalid"
                ? t("desktopLogin.failed")
                : formError(caught).message,
            );
          });
      }),
    [onLoggedIn, onError],
  );

  return (
    <Stack gap="xs">
      <Button
        variant="default"
        leftSection={<IconFingerprint size={18} />}
        onClick={() => {
          onError(null);
          void desktop?.auth.passkeyInBrowser().then(setWaiting);
        }}
      >
        {t("passkeys.login")}
      </Button>
      {waiting && (
        <Text size="sm" c="dimmed" ta="center">
          {t("desktopLogin.waiting")}
        </Text>
      )}
    </Stack>
  );
}

function CodeStep({
  ticket,
  onLoggedIn,
  onRestart,
}: {
  ticket: string;
  onLoggedIn: (session: LoggedIn) => Promise<void>;
  onRestart: (message: string | null) => void;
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
      await onLoggedIn(await api.loginCode({ ticket, code, deviceName: thisDeviceName() }));
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-code") {
        form.setFieldError("code", t("login.codeWrong"));
      } else if (caught instanceof ApiError && caught.code === "ticket-invalid") {
        onRestart(t("login.ticketInvalid"));
      } else {
        setError(formError(caught).message);
      }
    }
  });

  return (
    <AuthCard title={t("login.codeTitle")} text={t("login.codeText")}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <TextInput
            label={t("login.code")}
            autoComplete="one-time-code"
            data-autofocus
            key={form.key("code")}
            {...form.getInputProps("code")}
          />
          {error && (
            <Alert color="red" icon={<IconAlertCircle />}>
              {error}
            </Alert>
          )}
          <Button type="submit" loading={form.submitting} mt="xs">
            {t("login.submit")}
          </Button>
          {passkeysSupported() && (
            <PasskeyButton
              label={t("passkeys.instead")}
              ticket={ticket}
              onLoggedIn={onLoggedIn}
              onError={setError}
              onTicketInvalid={() => onRestart(t("login.ticketInvalid"))}
            />
          )}
          <Anchor component="button" type="button" size="sm" onClick={() => onRestart(null)}>
            {t("login.back")}
          </Anchor>
        </Stack>
      </form>
    </AuthCard>
  );
}
