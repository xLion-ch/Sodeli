import { Alert, Button, Stack, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { IconAlertCircle, IconServer } from "@tabler/icons-react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard } from "../components/AuthCard";
import { desktop } from "../desktop";
import { t } from "../i18n";

const route = getRouteApi("/server");

/** "/server", in the desktop app only: which Sodeli server to use, which the app checks before keeping it. */
export function Server() {
  const current = route.useLoaderData();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { url: current.url ?? current.suggestion ?? "" },
  });

  const submit = form.onSubmit(async ({ url }) => {
    if (!desktop) return;
    setError(null);
    const result = await desktop.server.set(url);
    if (result.ok) {
      await navigate({ to: "/" });
    } else if (result.error === "invalid") {
      form.setFieldError("url", t("server.invalid"));
    } else {
      setError(result.error === "unreachable" ? t("server.unreachableAt") : t("server.notSodeli"));
    }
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
    </AuthCard>
  );
}
