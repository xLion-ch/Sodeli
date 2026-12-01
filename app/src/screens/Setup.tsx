import { Alert, Anchor, Button, Code, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { hasLength, isEmail, isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCloudOff } from "@tabler/icons-react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api, ApiError } from "../api/client";
import { thisDeviceName } from "../auth/device";
import { setSession } from "../auth/session";
import { AuthCard } from "../components/AuthCard";
import { formError } from "../components/formErrors";
import { RestoreServerForm } from "../components/RestoreServerForm";
import { t } from "../i18n";

export const MIN_PASSWORD_LENGTH = 10;

const route = getRouteApi("/setup");

/**
 * "/setup": the first account, the admin, made with config.php's setup code while the server has no users. Or,
 * moving a server, its backup restored instead.
 */
export function Setup() {
  const status = route.useLoaderData();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { code: "", name: "", email: "", password: "" },
    validate: {
      code: isNotEmpty(t("setup.codeMissing")),
      name: isNotEmpty(t("form.nameMissing")),
      email: isEmail(t("form.emailInvalid")),
      password: hasLength({ min: MIN_PASSWORD_LENGTH }, t("form.passwordShort", { min: MIN_PASSWORD_LENGTH })),
    },
  });

  if (!status) {
    return (
      <AuthCard title={t("setup.title")}>
        <Alert color="red" icon={<IconCloudOff />}>
          {t("server.unreachable")}
        </Alert>
      </AuthCard>
    );
  }

  if (!status.configured) {
    return (
      <AuthCard title={t("setup.title")}>
        <Alert color="yellow" icon={<IconAlertCircle />}>
          <Stack gap="xs">
            <Text size="sm">{t("setup.notConfigured")}</Text>
            <Code block>{"'setup_code' => '…',"}</Code>
          </Stack>
        </Alert>
      </AuthCard>
    );
  }

  if (restoring) {
    return (
      <AuthCard title={t("restore.title")}>
        <RestoreServerForm onCancel={() => setRestoring(false)} />
      </AuthCard>
    );
  }

  const submit = form.onSubmit(async (values) => {
    setError(null);
    try {
      const session = await api.setup({
        ...values,
        deviceName: thisDeviceName(),
      });
      setSession(session);
      await navigate({ to: "/" });
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-setup-code") {
        form.setFieldError("code", t("setup.codeWrong"));
      } else if (caught instanceof ApiError && caught.code === "setup-done") {
        await navigate({ to: "/" });
      } else {
        const problem = formError(caught);
        if ("field" in problem) form.setFieldError(problem.field, problem.message);
        else setError(problem.message);
      }
    }
  });

  return (
    <AuthCard title={t("setup.title")} text={t("setup.text")}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <PasswordInput
            label={t("setup.code")}
            description={t("setup.codeHint")}
            autoComplete="off"
            key={form.key("code")}
            {...form.getInputProps("code")}
          />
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
            {t("setup.submit")}
          </Button>
          <Anchor component="button" type="button" size="sm" onClick={() => setRestoring(true)}>
            {t("restore.link")}
          </Anchor>
        </Stack>
      </form>
    </AuthCard>
  );
}
