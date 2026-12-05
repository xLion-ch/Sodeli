import { ActionIcon, Alert, Button, CopyButton, Group, Stack, Text, TextInput, Tooltip } from "@mantine/core";
import { IconAlertCircle, IconCheck, IconCopy, IconMailPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, ApiError, type Invitation } from "../../api/client";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";
import { timeAgo } from "../../i18n/time";
import { loadServerConfig } from "../../store/serverConfig";
import { useLocalQuery } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

/**
 * The admin's: one-time links that each make one account, and the ones still open. Where the server sends emails, a
 * link goes to the address given too; it's shown once either way.
 */
export function InvitationsSection() {
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [loads, setLoads] = useState(0);
  const mail = useLocalQuery(loadServerConfig, [])?.mail ?? false;
  const [note, setNote] = useState("");
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<{ url: string; email: string; emailed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .invitations(controller.signal)
      .then(({ invitations }) => setInvitations(invitations))
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [loads]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const to = mail ? email.trim() : "";
      const { url, emailed } = await api.createInvitation(note.trim(), to);
      setLink({ url, email: to, emailed });
      setNote("");
      setEmail("");
      setLoads((count) => count + 1);
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.field === "email"
          ? t(caught.code === "mail-off" ? "invitations.mailOff" : "invitations.emailInvalid")
          : formError(caught).message,
      );
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: number) => {
    setError(null);
    try {
      await api.deleteInvitation(id);
    } catch (caught) {
      setError(formError(caught).message);
    }
    setLoads((count) => count + 1);
  };

  return (
    <SettingsSection id="invitations" title={t("invitations.title")} text={t("invitations.text")}>
      <Group align="flex-end" gap="sm">
        <TextInput
          label={t("invitations.note")}
          placeholder={t("invitations.notePlaceholder")}
          value={note}
          maxLength={100}
          onChange={(event) => setNote(event.currentTarget.value)}
          style={{ flex: 1, minWidth: 180 }}
        />
        {mail && (
          <TextInput
            type="email"
            label={t("invitations.email")}
            placeholder={t("invitations.emailPlaceholder")}
            value={email}
            maxLength={254}
            onChange={(event) => setEmail(event.currentTarget.value)}
            style={{ flex: 1, minWidth: 180 }}
          />
        )}
        <Button leftSection={<IconMailPlus size={16} />} loading={busy} onClick={() => void create()}>
          {t("invitations.create")}
        </Button>
      </Group>

      {link && (
        <Alert color={link.email !== "" && !link.emailed ? "orange" : "teal"} title={t("invitations.created")}>
          <Stack gap="xs">
            <Text size="sm" data-invitation-emailed={link.email === "" ? undefined : link.emailed}>
              {link.email === ""
                ? t("invitations.createdText")
                : t(link.emailed ? "invitations.emailed" : "invitations.notEmailed", { email: link.email })}
            </Text>
            <TextInput
              readOnly
              value={link.url}
              onFocus={(event) => event.currentTarget.select()}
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

      {invitations && invitations.length > 0 && (
        <Stack gap="sm">
          <Text size="sm" fw={500}>
            {t("invitations.open")}
          </Text>
          {invitations.map((invitation) => (
            <Group key={invitation.id} justify="space-between" wrap="nowrap">
              <div style={{ minWidth: 0 }}>
                <Text size="sm" truncate>
                  {invitation.note ?? t("invitations.noNote")}
                </Text>
                <Text size="xs" c="dimmed">
                  {t("invitations.expires", { time: timeAgo(invitation.expiresAt) })}
                </Text>
              </div>
              <Button variant="subtle" color="red" size="xs" onClick={() => void withdraw(invitation.id)}>
                {t("invitations.withdraw")}
              </Button>
            </Group>
          ))}
        </Stack>
      )}
    </SettingsSection>
  );
}
