import {
  ActionIcon,
  Alert,
  Button,
  CopyButton,
  Group,
  Loader,
  Modal,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Tooltip,
} from "@mantine/core";
import { IconAlertCircle, IconCheck, IconCopy, IconKey, IconTrash, IconUser } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, type ServerUser } from "../../api/client";
import { useSession } from "../../auth/session";
import { formError } from "../../components/formErrors";
import { ConfirmationCancelled, useFreshConfirmation } from "../../components/freshConfirmation";
import { t } from "../../i18n";
import { SettingsSection } from "./SettingsSection";

/**
 * The admin's: the server's accounts; for one that forgot its password, a link that sets a new one, once, which the
 * admin hands over; and removing one. Both ask for the admin's password or a passkey, unless they gave it lately.
 */
export function UsersSection() {
  const me = useSession()?.user.id;
  const [users, setUsers] = useState<ServerUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [removing, setRemoving] = useState<ServerUser | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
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
  }, [loads]);

  const remove = async (user: ServerUser) => {
    setRemoving(null);
    setBusy(user.id);
    setError(null);
    setLink(null);
    setRemoved(null);
    try {
      await confirmed(() => api.removeUser(user.id));
      setRemoved(user.name);
      setLoads((count) => count + 1);
    } catch (caught) {
      if (!(caught instanceof ConfirmationCancelled)) setError(formError(caught).message);
    } finally {
      setBusy(null);
    }
  };

  const makeLink = async (user: ServerUser) => {
    setBusy(user.id);
    setError(null);
    setLink(null);
    setRemoved(null);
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
    <SettingsSection id="users" title={t("users.title")} text={t("users.text")}>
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
      {removed && (
        <Alert color="teal" icon={<IconCheck />} data-user-removed>
          {t("users.removed", { name: removed })}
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
                <Group gap={4} wrap="nowrap">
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
                  <Button
                    variant="subtle"
                    color="red"
                    size="xs"
                    leftSection={<IconTrash size={14} />}
                    disabled={busy !== null}
                    onClick={() => setRemoving(user)}
                  >
                    {t("users.remove")}
                  </Button>
                </Group>
              )}
            </Group>
          ))}
        </Stack>
      )}
      <Modal
        opened={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("users.removeTitle", { name: removing?.name ?? "" })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">{t("users.removeText", { name: removing?.name ?? "" })}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRemoving(null)}>
              {t("common.cancel")}
            </Button>
            <Button color="red" onClick={() => removing && void remove(removing)}>
              {t("users.removeSubmit")}
            </Button>
          </Group>
        </Stack>
      </Modal>
      {dialog}
    </SettingsSection>
  );
}
