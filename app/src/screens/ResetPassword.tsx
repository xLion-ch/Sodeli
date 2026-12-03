import { Alert, Anchor, Button, PasswordInput, Stack, Text } from "@mantine/core";
import { hasLength, useForm } from "@mantine/form";
import { IconAlertCircle, IconCheck, IconCloudOff } from "@tabler/icons-react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { api, ApiError } from "../api/client";
import { AuthCard } from "../components/AuthCard";
import { formError } from "../components/formErrors";
import { t } from "../i18n";
import { MIN_PASSWORD_LENGTH } from "./Setup";

const route = getRouteApi("/reset/$token");

/** "/reset/<token>": the admin's reset link, which sets a new password for one account, once. */
export function ResetPassword() {
  const { token } = route.useParams();
  const reset = route.useLoaderData();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { password: "" },
    validate: {
      password: hasLength({ min: MIN_PASSWORD_LENGTH }, t("form.passwordShort", { min: MIN_PASSWORD_LENGTH })),
    },
  });

  const submit = form.onSubmit(async ({ password }) => {
    setError(null);
    try {
      await api.resetWithLink(token, password);
      setDone(true);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "reset-invalid") {
        setError(t("reset.linkInvalid"));
      } else {
        const problem = formError(caught);
        if ("field" in problem) form.setFieldError(problem.field, problem.message);
        else setError(problem.message);
      }
    }
  });

  return (
    <AuthCard title={t("reset.title")}>
      {reset.kind === "offline" ? (
        <Alert color="red" icon={<IconCloudOff />}>
          {t("server.unreachable")}
        </Alert>
      ) : reset.kind === "invalid" ? (
        <Alert color="yellow" icon={<IconAlertCircle />}>
          {t("reset.linkInvalid")}
        </Alert>
      ) : done ? (
        <Alert color="teal" icon={<IconCheck />} data-reset-done>
          {t("reset.done")}
        </Alert>
      ) : (
        <form onSubmit={submit}>
          <Stack gap="sm">
            <Text size="sm">{t("reset.linkText", { name: reset.name, email: reset.email })}</Text>
            <PasswordInput
              label={t("password.new")}
              description={t("form.passwordHint", { min: MIN_PASSWORD_LENGTH })}
              autoComplete="new-password"
              data-autofocus
              key={form.key("password")}
              {...form.getInputProps("password")}
            />
            {error && (
              <Alert color="red" icon={<IconAlertCircle />}>
                {error}
              </Alert>
            )}
            <Button type="submit" loading={form.submitting} mt="xs">
              {t("reset.submit")}
            </Button>
          </Stack>
        </form>
      )}
      {(done || reset.kind !== "open") && (
        <Anchor component={Link} to="/login" size="sm" ta="center">
          {t("reset.toLogin")}
        </Anchor>
      )}
    </AuthCard>
  );
}
