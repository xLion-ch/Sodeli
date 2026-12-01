import { Alert, Button, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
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

/** "/join/<token>": an invitation link, which makes an account and logs this device in. */
export function Join() {
  const { token } = route.useParams();
  const invitation = route.useLoaderData();
  const session = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { name: "", email: "", password: "" },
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

  const submit = form.onSubmit(async (values) => {
    setError(null);
    try {
      setSession(await api.join(token, { ...values, deviceName: thisDeviceName() }));
      await navigate({ to: "/" });
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "email-taken") {
        form.setFieldError("email", t("join.emailTaken"));
      } else if (caught instanceof ApiError && caught.code === "invitation-invalid") {
        setError(t("join.invalid"));
      } else {
        const problem = formError(caught);
        if ("field" in problem) form.setFieldError(problem.field, problem.message);
        else setError(problem.message);
      }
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
          {error && (
            <Alert color="red" icon={<IconAlertCircle />}>
              {error}
            </Alert>
          )}
          <Button type="submit" loading={form.submitting} mt="xs">
            {t("join.submit")}
          </Button>
        </Stack>
      </form>
    </AuthCard>
  );
}
