import { Button, PasswordInput, Stack, Text } from "@mantine/core";
import { isNotEmpty, useForm } from "@mantine/form";
import { api, ApiError } from "../../api/client";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";

/** The install code, from var/install-code-…, which every later step sends along. */
export function CodeStep({
  code,
  onDone,
  onSetUp,
}: {
  code: string;
  onDone: (code: string) => void;
  onSetUp: () => void;
}) {
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { code },
    validate: { code: isNotEmpty(t("setup.codeMissing")) },
  });

  const submit = form.onSubmit(async (values) => {
    try {
      await api.installCode(values.code);
      onDone(values.code);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "wrong-install-code")
        form.setFieldError("code", t("setup.codeWrong"));
      else if (caught instanceof ApiError && caught.code === "setup-done") onSetUp();
      else form.setFieldError("code", formError(caught).message);
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <Text size="sm">{t("install.code.text")}</Text>
        <PasswordInput
          label={t("setup.code")}
          description={t("setup.codeHint")}
          autoComplete="off"
          placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
          data-autofocus
          key={form.key("code")}
          {...form.getInputProps("code")}
        />
        <Button type="submit" loading={form.submitting} mt="xs">
          {t("common.continue")}
        </Button>
      </Stack>
    </form>
  );
}
