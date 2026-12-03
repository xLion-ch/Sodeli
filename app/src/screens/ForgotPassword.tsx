import { Alert, Anchor, Button, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { hasLength, isEmail, isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCheck, IconCloudOff } from "@tabler/icons-react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { api, ApiError } from "../api/client";
import { AuthCard } from "../components/AuthCard";
import { formError } from "../components/formErrors";
import { t } from "../i18n";
import { MIN_PASSWORD_LENGTH } from "./Setup";

const route = getRouteApi("/reset");

/**
 * "/reset": a forgotten password. Where the server sends emails, a code goes to the account's address, which this
 * screen takes with the new password; the email has no link. Elsewhere only the admin's reset link helps.
 */
export function ForgotPassword() {
  const server = route.useLoaderData();
  const [email, setEmail] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  return (
    <AuthCard title={t("reset.title")}>
      {server === null ? (
        <Alert color="red" icon={<IconCloudOff />}>
          {t("server.unreachable")}
        </Alert>
      ) : done ? (
        <Alert color="teal" icon={<IconCheck />} data-reset-done>
          {t("reset.done")}
        </Alert>
      ) : !server.byEmail ? (
        <Alert color="yellow" icon={<IconAlertCircle />}>
          {t("reset.noMail")}
        </Alert>
      ) : email === null ? (
        <AskForCode onSent={setEmail} />
      ) : (
        <EnterCode email={email} onAgain={() => setEmail(null)} onDone={() => setDone(true)} />
      )}
      <Anchor component={Link} to="/login" size="sm" ta="center">
        {done ? t("reset.toLogin") : t("reset.back")}
      </Anchor>
    </AuthCard>
  );
}

function AskForCode({ onSent }: { onSent: (email: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { email: "" },
    validate: { email: isEmail(t("form.emailInvalid")) },
  });

  const submit = form.onSubmit(async ({ email }) => {
    setError(null);
    try {
      await api.requestResetCode(email.trim());
      onSent(email.trim());
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "mail-off") setError(t("reset.noMail"));
      else setError(formError(caught).message);
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <Text size="sm">{t("reset.emailText")}</Text>
        <TextInput
          label={t("form.email")}
          type="email"
          autoComplete="username"
          data-autofocus
          key={form.key("email")}
          {...form.getInputProps("email")}
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Button type="submit" loading={form.submitting} mt="xs">
          {t("reset.send")}
        </Button>
      </Stack>
    </form>
  );
}

function EnterCode({ email, onAgain, onDone }: { email: string; onAgain: () => void; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { code: "", password: "" },
    validate: {
      code: isNotEmpty(t("login.codeMissing")),
      password: hasLength({ min: MIN_PASSWORD_LENGTH }, t("form.passwordShort", { min: MIN_PASSWORD_LENGTH })),
    },
  });

  const submit = form.onSubmit(async ({ code, password }) => {
    setError(null);
    try {
      await api.resetWithCode({ email, code, password });
      onDone();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-code") {
        form.setFieldError("code", t("reset.codeWrong"));
      } else {
        const problem = formError(caught);
        if ("field" in problem) form.setFieldError(problem.field, problem.message);
        else setError(problem.message);
      }
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <Text size="sm">{t("reset.codeText", { email })}</Text>
        <TextInput
          label={t("reset.code")}
          autoComplete="one-time-code"
          data-autofocus
          key={form.key("code")}
          {...form.getInputProps("code")}
        />
        <PasswordInput
          label={t("password.new")}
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
          {t("reset.submit")}
        </Button>
        <Anchor component="button" type="button" size="sm" onClick={onAgain}>
          {t("reset.again")}
        </Anchor>
      </Stack>
    </form>
  );
}
