import { ActionIcon, Alert, Button, CopyButton, Group, Stack, Text, TextInput, Tooltip } from "@mantine/core";
import { IconAlertCircle, IconCheck, IconCopy, IconDownload } from "@tabler/icons-react";
import { useState } from "react";
import { api, type DatabaseInput, type MailInput, type UpdatePolicy } from "../../api/client";
import { formError } from "../../components/formErrors";
import { saveFile } from "../../export/save";
import { t } from "../../i18n";
import { UpdatePolicyInput } from "./UpdatePolicyInput";

/**
 * The cron's address and the update setting, then config.php: written by the server, or, where it may not, downloaded
 * here for the admin to upload by FTP.
 */
export function CronStep({
  code,
  database,
  mail,
  cronToken,
  policy,
  onPolicy,
  onDone,
}: {
  code: string;
  database: DatabaseInput;
  mail: MailInput | null;
  cronToken: string;
  policy: UpdatePolicy;
  onPolicy: (policy: UpdatePolicy) => void;
  onDone: () => void;
}) {
  const [config, setConfig] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${window.location.origin}/api/cron`;
  const header = `Authorization: Bearer ${cronToken}`;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.installConfig({ code, database, mail, cronToken, updates: policy });
      if (result.written) onDone();
      else setConfig(result.config);
    } catch (caught) {
      setError(formError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const uploaded = async () => {
    setBusy(true);
    setError(null);
    try {
      if ((await api.setupStatus()).configured) onDone();
      else setError(t("install.config.missing"));
    } catch (caught) {
      setError(formError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm">
      <Text size="sm">{t("install.cron.text")}</Text>
      <CopyField label={t("install.cron.url")} value={url} data-cron-url />
      <CopyField
        label={t("install.cron.header")}
        description={t("install.cron.headerHint")}
        value={header}
        data-cron-header
      />
      <UpdatePolicyInput value={policy} onChange={onPolicy} disabled={config !== null} />
      {config !== null && (
        <Alert color="orange" icon={<IconAlertCircle />}>
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t("install.config.manual")}</Text>
            <Button
              size="xs"
              variant="default"
              leftSection={<IconDownload size={14} />}
              onClick={() => void saveFile("config.php", new Blob([config], { type: "text/plain" }))}
            >
              {t("install.config.download")}
            </Button>
          </Stack>
        </Alert>
      )}
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      <Group justify="flex-end" mt="xs">
        {config === null ? (
          <Button loading={busy} onClick={() => void save()}>
            {t("install.cron.save")}
          </Button>
        ) : (
          <Button loading={busy} onClick={() => void uploaded()}>
            {t("common.continue")}
          </Button>
        )}
      </Group>
    </Stack>
  );
}

/** A value to copy into the cron service: read-only, selected on focus, with a Copy button. */
function CopyField({
  label,
  description,
  value,
  ...data
}: {
  label: string;
  description?: string;
  value: string;
  "data-cron-url"?: boolean;
  "data-cron-header"?: boolean;
}) {
  return (
    <TextInput
      readOnly
      label={label}
      description={description}
      value={value}
      onFocus={(event) => event.currentTarget.select()}
      {...data}
      rightSectionPointerEvents="all"
      rightSection={
        <CopyButton value={value}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? t("common.copied") : t("common.copy")} withArrow>
              <ActionIcon
                variant="subtle"
                color={copied ? "teal" : "gray"}
                aria-label={t("common.copy")}
                onClick={copy}
              >
                {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      }
    />
  );
}
