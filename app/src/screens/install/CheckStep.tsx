import { Alert, Button, Group, Loader, Stack, Text } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, type Requirement } from "../../api/client";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";
import { Requirements } from "./Requirements";

/**
 * What the webspace offers. That var/ isn't served, only the browser can tell: it fetches the file the server just
 * wrote there, from the server's address, and must get the app instead.
 */
export function CheckStep({ code, onDone }: { code: string; onDone: () => void }) {
  const [checks, setChecks] = useState<Requirement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api
      .installCheck(code)
      .then(async ({ checks, probe }) => {
        const served = await fetch(probe.path, { cache: "no-store", signal: controller.signal })
          .then((response) => response.text())
          .then((text) => text.includes(probe.contents))
          .catch(() => false);
        const varServed: Requirement = { id: "var-served", level: served ? "error" : "ok", value: "" };
        const at = checks.findIndex((check) => check.id === "var-writable") + 1;
        setChecks([...checks.slice(0, at), varServed, ...checks.slice(at)]);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      })
      .finally(() => setBusy(false));
    return () => controller.abort();
  }, [code, loads]);

  const again = () => {
    setBusy(true);
    setLoads((count) => count + 1);
  };

  const blocked = checks?.some((check) => check.level === "error") ?? true;
  const varServed = checks?.some((check) => check.id === "var-served" && check.level === "error") ?? false;

  return (
    <Stack gap="sm">
      <Text size="sm">{t("install.check.text")}</Text>
      {checks ? <Requirements checks={checks} /> : busy && <Loader size="sm" />}
      {varServed && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {t("install.check.varServedHint")}
        </Alert>
      )}
      {checks && blocked && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {t("install.check.blocked")}
        </Alert>
      )}
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      <Group justify="space-between" mt="xs">
        <Button variant="default" loading={busy} onClick={again}>
          {t("install.check.again")}
        </Button>
        <Button disabled={blocked} onClick={onDone}>
          {t("common.continue")}
        </Button>
      </Group>
    </Stack>
  );
}
