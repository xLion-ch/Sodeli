import { Alert, Button, Group, Modal, PasswordInput, Stack, Text } from "@mantine/core";
import { hasLength, isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCheck, IconKey } from "@tabler/icons-react";
import { useState } from "react";
import { api, ApiError } from "../../api/client";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";
import { MIN_PASSWORD_LENGTH } from "../Setup";
import { SettingsSection } from "./SettingsSection";

/** The account's password: changed with the current one, which logs out its other devices. */
export function PasswordSection() {
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(false);

  return (
    <SettingsSection id="password" title={t("password.title")} text={t("password.text")}>
      {changed && (
        <Alert color="teal" icon={<IconCheck />} data-password-changed>
          {t("password.changed")}
        </Alert>
      )}
      <Group>
        <Button variant="default" leftSection={<IconKey size={16} />} onClick={() => setChanging(true)}>
          {t("password.change")}
        </Button>
      </Group>
      <Modal opened={changing} onClose={() => setChanging(false)} title={t("password.changeTitle")} centered>
        {changing && (
          <ChangePassword
            onChanged={() => {
              setChanging(false);
              setChanged(true);
            }}
          />
        )}
      </Modal>
    </SettingsSection>
  );
}

function ChangePassword({ onChanged }: { onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { password: "", newPassword: "" },
    validate: {
      password: isNotEmpty(t("login.passwordMissing")),
      newPassword: hasLength({ min: MIN_PASSWORD_LENGTH }, t("form.passwordShort", { min: MIN_PASSWORD_LENGTH })),
    },
  });

  const submit = form.onSubmit(async ({ password, newPassword }) => {
    setError(null);
    try {
      await api.changePassword(password, newPassword);
      onChanged();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-password") {
        form.setFieldError("password", t("twoFactor.passwordWrong"));
      } else {
        const problem = formError(caught);
        if ("field" in problem) form.setFieldError(problem.field, problem.message);
        else setError(problem.message);
      }
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <Text size="sm">{t("password.changeText")}</Text>
        <PasswordInput
          label={t("password.current")}
          autoComplete="current-password"
          data-autofocus
          key={form.key("password")}
          {...form.getInputProps("password")}
        />
        <PasswordInput
          label={t("password.new")}
          description={t("form.passwordHint", { min: MIN_PASSWORD_LENGTH })}
          autoComplete="new-password"
          key={form.key("newPassword")}
          {...form.getInputProps("newPassword")}
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button type="submit" loading={form.submitting}>
            {t("password.submit")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
