import { Alert, Anchor, Button, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { hasLength, isEmail, isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCloudOff } from "@tabler/icons-react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api, ApiError } from "../api/client";
import { thisDeviceName } from "../auth/device";
import { requestLogout } from "../auth/logout";
import { setSession, useSession } from "../auth/session";
import { AuthCard } from "../components/AuthCard";
import { formError } from "../components/formErrors";
import { t } from "../i18n";
import { MIN_PASSWORD_LENGTH } from "./Setup";

const route = getRouteApi("/join/$token");

/**
 * "/join/<token>": an invitation link, which makes an account and logs this device in. One the admin emailed makes it
 * with that address alone; another, where the server sends emails, with an address it confirms first, by a code it
 * emails there.
 */
export function Join() {
  const { token } = route.useParams();
  const invitation = route.useLoaderData();
  const session = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  /** The address a code was emailed to, which the form then asks for. */
  const [sent, setSent] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: {
      name: "",
      email: invitation.kind === "open" ? (invitation.email ?? "") : "",
      password: "",
      code: "",
    },
    validate: {
      name: isNotEmpty(t("form.nameMissing")),
      email: isEmail(t("form.emailInvalid")),
      password: hasLength({ min: MIN_PASSWORD_LENGTH }, t("form.passwordShort", { min: MIN_PASSWORD_LENGTH })),
    },
  });

  if (invitation.kind !== "open") {
    return (
      <AuthCard title={t("join.title")}>
        {invitation.kind === "offline" ? (
          <Alert color="red" icon={<IconCloudOff />}>
            {t("server.unreachable")}
          </Alert>
        ) : (
          <Alert color="yellow" icon={<IconAlertCircle />}>
            {t("join.invalid")}
          </Alert>
        )}
      </AuthCard>
    );
  }

  if (session) {
    return (
      <AuthCard title={t("join.title")}>
        <Text size="sm">{t("join.loggedIn", { name: session.user.name })}</Text>
        <Button variant="default" onClick={() => void requestLogout()}>
          {t("auth.logout")}
        </Button>
      </AuthCard>
    );
  }

  const sendCode = async (email: string) => {
    await api.joinCode(token, email);
    form.setFieldValue("code", "");
    setSent(email);
  };

  const showError = (caught: unknown) => {
    if (caught instanceof ApiError && caught.code === "email-taken") {
      form.setFieldError("email", t("join.emailTaken"));
    } else if (caught instanceof ApiError && caught.code === "invitation-email") {
      form.setFieldError("email", t("join.emailOther"));
    } else if (caught instanceof ApiError && caught.code === "wrong-code") {
      form.setFieldError("code", t("reset.codeWrong"));
    } else if (caught instanceof ApiError && caught.code === "mail-failed") {
      setError(t("join.mailFailed"));
    } else if (caught instanceof ApiError && caught.code === "invitation-invalid") {
      setError(t("join.invalid"));
    } else {
      const problem = formError(caught);
      if ("field" in problem) form.setFieldError(problem.field, problem.message);
      else setError(problem.message);
    }
  };

  const submit = form.onSubmit(async ({ name, email, password, code }) => {
    setError(null);
    try {
      if (invitation.confirm && sent !== email) return await sendCode(email);
      const confirmed = invitation.confirm ? { code } : {};
      setSession(await api.join(token, { name, email, password, ...confirmed, deviceName: thisDeviceName() }));
      await navigate({ to: "/" });
    } catch (caught) {
      showError(caught);
    }
  });

  return (
    <AuthCard title={t("join.title")} text={t("join.text", { name: invitation.invitedBy })}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <TextInput
            label={t("form.name")}
            autoComplete="name"
            key={form.key("name")}
            {...form.getInputProps("name")}
          />
          <TextInput
            label={t("form.email")}
            type="email"
            autoComplete="email"
            readOnly={invitation.email !== null || sent !== null}
            description={invitation.email !== null ? t("join.emailBound") : undefined}
            key={form.key("email")}
            {...form.getInputProps("email")}
          />
          <PasswordInput
            label={t("form.password")}
            description={t("form.passwordHint", { min: MIN_PASSWORD_LENGTH })}
            autoComplete="new-password"
            key={form.key("password")}
            {...form.getInputProps("password")}
          />
          {sent !== null && (
            <>
              <Text size="sm">{t("join.codeText", { email: sent })}</Text>
              <TextInput
                label={t("reset.code")}
                autoComplete="one-time-code"
                data-autofocus
                key={form.key("code")}
                {...form.getInputProps("code")}
              />
            </>
          )}
          {error && (
            <Alert color="red" icon={<IconAlertCircle />}>
              {error}
            </Alert>
          )}
          <Button type="submit" loading={form.submitting} mt="xs">
            {invitation.confirm && sent === null ? t("join.sendCode") : t("join.submit")}
          </Button>
          {sent !== null && (
            <>
              <Anchor component="button" type="button" size="sm" onClick={() => void sendCode(sent).catch(showError)}>
                {t("reset.again")}
              </Anchor>
              <Anchor component="button" type="button" size="sm" onClick={() => setSent(null)}>
                {t("join.edit")}
              </Anchor>
            </>
          )}
        </Stack>
      </form>
    </AuthCard>
  );
}
