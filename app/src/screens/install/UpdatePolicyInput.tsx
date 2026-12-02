import { Radio, Stack } from "@mantine/core";
import type { UpdatePolicy } from "../../api/client";
import { t } from "../../i18n";

/** Whether the server updates itself (Update\UpdateSettings): in the installer, and in the settings' Server. */
export function UpdatePolicyInput({
  value,
  onChange,
  disabled = false,
}: {
  value: UpdatePolicy;
  onChange: (policy: UpdatePolicy) => void;
  disabled?: boolean;
}) {
  return (
    <Radio.Group label={t("updates.label")} value={value} onChange={(policy) => onChange(policy as UpdatePolicy)}>
      <Stack gap="xs" mt={6}>
        <Radio
          value="automatic"
          label={t("updates.automatic")}
          description={t("updates.automaticHint")}
          disabled={disabled}
        />
        <Radio value="notify" label={t("updates.notify")} description={t("updates.notifyHint")} disabled={disabled} />
        <Radio value="off" label={t("updates.off")} description={t("updates.offHint")} disabled={disabled} />
      </Stack>
    </Radio.Group>
  );
}
