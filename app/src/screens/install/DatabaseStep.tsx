import { Alert, Button, Group, NumberInput, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { IconAlertCircle, IconCheck } from "@tabler/icons-react";
import { useState } from "react";
import { api, type DatabaseInput } from "../../api/client";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";

type Result = { ok: true; text: string } | { ok: false; text: string };

/** The database's access, checked by the server before the installer goes on. */
export function DatabaseStep({
  code,
  database,
  onDone,
}: {
  code: string;
  database: DatabaseInput;
  onDone: (database: DatabaseInput) => void;
}) {
  const [values, setValues] = useState(database);
  const [result, setResult] = useState<{ for: DatabaseInput; result: Result } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (field: keyof DatabaseInput) => (value: string | number) => setValues({ ...values, [field]: value });
  const checked = result?.result.ok === true && JSON.stringify(result.for) === JSON.stringify(values);

  const check = async () => {
    setBusy(true);
    try {
      const answer = await api.installDatabase(code, values);
      const text = answer.ok
        ? t(answer.state === "sodeli" ? "install.database.sodeli" : "install.database.empty", {
            version: answer.version,
          })
        : t(
            answer.error === "database-version"
              ? "install.database.version"
              : answer.error === "database-not-empty"
                ? "install.database.notEmpty"
                : "install.database.unreachable",
            { detail: answer.detail },
          );
      setResult({ for: values, result: { ok: answer.ok, text } });
    } catch (caught) {
      setResult({ for: values, result: { ok: false, text: formError(caught).message } });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm">
      <Text size="sm">{t("install.database.text")}</Text>
      <Group grow align="flex-start" gap="sm">
        <TextInput
          label={t("install.database.host")}
          value={values.host}
          onChange={(event) => set("host")(event.currentTarget.value)}
          autoCapitalize="none"
          spellCheck={false}
          style={{ flexGrow: 3 }}
        />
        <NumberInput
          label={t("install.database.port")}
          value={values.port}
          onChange={(value) => set("port")(typeof value === "number" ? value : Number(value) || 0)}
          min={1}
          max={65535}
          hideControls
          style={{ flexGrow: 1 }}
        />
      </Group>
      <TextInput
        label={t("install.database.name")}
        value={values.name}
        onChange={(event) => set("name")(event.currentTarget.value)}
        autoCapitalize="none"
        spellCheck={false}
      />
      <TextInput
        label={t("install.database.user")}
        value={values.user}
        onChange={(event) => set("user")(event.currentTarget.value)}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
      />
      <PasswordInput
        label={t("install.database.password")}
        value={values.password}
        onChange={(event) => set("password")(event.currentTarget.value)}
        autoComplete="off"
      />
      {result && (
        <Alert
          color={result.result.ok ? "teal" : "red"}
          icon={result.result.ok ? <IconCheck /> : <IconAlertCircle />}
          data-database-result
        >
          {result.result.text}
        </Alert>
      )}
      <Group justify="space-between" mt="xs">
        <Button variant="default" loading={busy} onClick={() => void check()}>
          {t("install.database.test")}
        </Button>
        <Button
          disabled={!checked}
          onClick={() => onDone(values)}
          title={checked ? undefined : t("install.database.unchecked")}
        >
          {t("common.continue")}
        </Button>
      </Group>
    </Stack>
  );
}
