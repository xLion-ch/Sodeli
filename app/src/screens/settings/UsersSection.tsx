import {
  ActionIcon,
  Alert,
  Button,
  CopyButton,
  Group,
  Loader,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Tooltip,
} from "@mantine/core";
import { IconAlertCircle, IconCheck, IconCopy, IconKey, IconUser } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, type ServerUser } from "../../api/client";
import { useSession } from "../../auth/session";
import { formError } from "../../components/formErrors";
import { ConfirmationCancelled, useFreshConfirmation } from "../../components/freshConfirmation";
import { t } from "../../i18n";
import { SettingsSection } from "./SettingsSection";

/**
 * The admin's: the server's accounts, and for one that forgot its password, a link that sets a new one, once, which
 * the admin hands over. Making one asks for the admin's password or a passkey, unless they gave it lately.
 */
export function UsersSection() {
  const me = useSession()?.user.id;
  const [users, setUsers] = useState<ServerUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const { confirmed, dialog } = useFreshConfirmation();

  useEffect(() => {
    const controller = new AbortController();
    api
      .users(controller.signal)
      .then(({ users }) => setUsers(users))
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, []);

  const makeLink = async (user: ServerUser) => {
    setBusy(user.id);
    setError(null);
    setLink(null);
    try {
      const { url } = await confirmed(() => api.resetLink(user.id));
      setLink({ name: user.name, url });
    } catch (caught) {
      if (!(caught instanceof ConfirmationCancelled)) setError(formError(caught).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsSection title={t("users.title")} text={t("users.text")}>
      {link && (
        <Alert color="teal" title={t("users.resetLinkMade", { name: link.name })}>
          <Stack gap="xs">
            <Text size="sm">{t("users.resetLinkText", { name: link.name })}</Text>
            <TextInput
              readOnly
              value={link.url}
              onFocus={(event) => event.currentTarget.select()}
              data-reset-link
              rightSectionPointerEvents="all"
              rightSection={
                <CopyButton value={link.url}>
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
          </Stack>
        </Alert>
      )}
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {!users && !error && <Loader size="sm" />}
      {users && (
        <Stack gap="sm" data-users>
          {users.map((user) => (
            <Group key={user.id} justify="space-between" wrap="nowrap" data-user={user.email}>
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                <ThemeIcon variant="light" color="gray" size="lg">
                  <IconUser size={18} />
                </ThemeIcon>
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={500} truncate>
                    {user.id === me ? t("users.you", { name: user.name }) : user.name}
                  </Text>
                  <Text size="xs" c="dimmed" truncate>
                    {user.email}
                  </Text>
                </div>
              </Group>
              {user.id !== me && (
                <Button
                  variant="subtle"
                  size="xs"
                  leftSection={<IconKey size={14} />}
                  loading={busy === user.id}
                  disabled={busy !== null && busy !== user.id}
                  onClick={() => void makeLink(user)}
                >
                  {t("users.resetLink")}
                </Button>
              )}
            </Group>
          ))}
        </Stack>
      )}
      {dialog}
    </SettingsSection>
  );
}
