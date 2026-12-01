import { Alert, Anchor, Button, FileInput, PasswordInput, Progress, Stack, Text } from "@mantine/core";
import { isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCheck, IconFileZip } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError } from "../api/client";
import { NotABackup } from "../backup/format";
import { restoreServer } from "../backup/server";
import { t } from "../i18n";
import { formError } from "./formErrors";

/**
 * Restores the admin's backup of a whole server onto this one, while it has no accounts, with its setup code (on the
 * setup screen). Interrupted, it can run again, from the start.
 */
export function RestoreServerForm({ onCancel }: { onCancel: () => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<{ code: string; file: File | null }>({
    mode: "uncontrolled",
    initialValues: { code: "", file: null },
    validate: {
      code: isNotEmpty(t("setup.codeMissing")),
      file: (value) => (value ? null : t("restore.fileMissing")),
    },
  });

  if (done) {
    return (
      <Alert color="teal" icon={<IconCheck />}>
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t("restore.done")}</Text>
          <Button size="xs" renderRoot={(props) => <Link to="/login" {...props} />}>
            {t("login.submit")}
          </Button>
        </Stack>
      </Alert>
    );
  }

  const submit = form.onSubmit(async ({ code, file }) => {
    setError(null);
    setProgress(0);
    try {
      await restoreServer(new Uint8Array(await file!.arrayBuffer()), code, (step, total) =>
        setProgress((100 * step) / total),
      );
      setDone(true);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-setup-code")
        form.setFieldError("code", t("setup.codeWrong"));
      else if (caught instanceof ApiError && caught.code === "schema-differs") setError(t("restore.schemaDiffers"));
      else if (caught instanceof NotABackup) form.setFieldError("file", t("backup.notABackup"));
      else setError(formError(caught).message);
    } finally {
      setProgress(null);
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {t("restore.text")}
        </Text>
        <PasswordInput
          label={t("setup.code")}
          description={t("setup.codeHint")}
          autoComplete="off"
          key={form.key("code")}
          {...form.getInputProps("code")}
        />
        <FileInput
          label={t("restore.file")}
          placeholder={t("restore.filePlaceholder")}
          accept=".zip,application/zip"
          leftSection={<IconFileZip size={16} />}
          clearable
          key={form.key("file")}
          {...form.getInputProps("file")}
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        {progress !== null && <Progress value={progress} animated />}
        <Button type="submit" loading={form.submitting} mt="xs">
          {t("restore.submit")}
        </Button>
        <Anchor component="button" type="button" size="sm" onClick={onCancel}>
          {t("restore.back")}
        </Anchor>
      </Stack>
    </form>
  );
}
