import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  CopyButton,
  Group,
  Loader,
  Modal,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconAlertCircle, IconCheck, IconCopy, IconLink } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, ApiError, type ShareLink } from "../api/client";
import { t } from "../i18n";
import { timeAgo } from "../i18n/time";
import { canSealAgain, isPageSealed, makePagePlain, sealPageAgain } from "./encryption/plain";
import { PlainConfirm, SealAgainOffer } from "./encryption/PlainConfirm";
import { formError } from "./formErrors";
import { useStore, useSyncer } from "../store/useStore";

/**
 * A page's links: whoever has one sees the page and its subpages without an account (SharedScreen), and edits them
 * too where the link was made editable (off unless chosen). The space's owners and editors make them, and revoke
 * them; a link shows once, as it's made, since the server keeps only its hash. It needs the server. A page of an
 * encrypted space is rewritten in plaintext first, as the link needs, once that's confirmed; its
 * last link revoked, it may be encrypted again.
 */
export function ShareLinks({
  space,
  page,
  editable,
  opened,
  onClose,
}: {
  space: string;
  page: string;
  editable: boolean;
  opened: boolean;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={t("links.title")} size="lg">
      {opened && <LinksList space={space} page={page} editable={editable} />}
    </Modal>
  );
}

function LinksList({ space, page, editable }: { space: string; page: string; editable: boolean }) {
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sealable, setSealable] = useState(false);
  // Counts up to load the list again.
  const [loads, setLoads] = useState(0);
  const store = useStore();
  const syncer = useSyncer();

  useEffect(() => {
    const controller = new AbortController();
    api
      .links(space, page, controller.signal)
      .then(({ links }) => {
        setLinks(links);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [space, page, loads]);

  const create = async (plainNow = false) => {
    if (!plainNow && (await isPageSealed(store, space, page))) return setConfirming(true);
    setCreating(true);
    setSealable(false);
    try {
      if (plainNow) await makePagePlain(store, syncer, space, page);
      setCreated((await api.createLink(space, page, editing)).url);
      setConfirming(false);
      setError(null);
    } catch (caught) {
      if (caught instanceof Error && caught.message === "key-missing") setError(t("encryption.keyNeeded"));
      else if (caught instanceof ApiError && caught.code === "encrypted") setError(t("encryption.stillEncrypted"));
      else setError(formError(caught).message);
    } finally {
      setCreating(false);
      setLoads((count) => count + 1);
    }
  };

  const revoke = async (link: ShareLink) => {
    try {
      await api.deleteLink(space, link.id);
      setError(null);
      setSealable(await canSealAgain(store, space, page, (links?.length ?? 1) > 1));
    } catch (caught) {
      setError(formError(caught).message);
    }
    setLoads((count) => count + 1);
  };

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        {t("links.text")}
      </Text>
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {created && (
        <Alert color="teal" title={t("links.created")}>
          <Stack gap="xs">
            <Text size="sm">{t("links.createdText")}</Text>
            <TextInput
              readOnly
              value={created}
              aria-label={t("links.created")}
              onFocus={(event) => event.currentTarget.select()}
              rightSectionPointerEvents="all"
              rightSection={
                <CopyButton value={created}>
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
      {confirming && (
        <PlainConfirm
          text={t("encryption.shareLinkText")}
          onConfirm={() => create(true)}
          onCancel={() => setConfirming(false)}
        />
      )}
      {sealable && (
        <SealAgainOffer text={t("encryption.sealLinkText")} onSeal={() => sealPageAgain(store, syncer, space, page)} />
      )}
      {!links && !error && <Loader size="sm" />}
      {links && links.length === 0 && (
        <Text size="sm" c="dimmed">
          {t("links.none")}
        </Text>
      )}
      {links && links.length > 0 && (
        <Stack gap="xs" data-links>
          {links.map((link) => (
            <Group key={link.id} justify="space-between" wrap="nowrap" data-link={link.id}>
              <Group gap="sm" wrap="nowrap">
                <IconLink size={16} />
                <Text size="sm">
                  {link.createdBy
                    ? t("links.madeBy", { time: timeAgo(link.createdAt), name: link.createdBy })
                    : t("links.made", { time: timeAgo(link.createdAt) })}
                </Text>
                <Badge size="sm" variant="light" color={link.editable ? undefined : "gray"}>
                  {link.editable ? t("shared.canEdit") : t("spaces.readOnly")}
                </Badge>
              </Group>
              {editable && (
                <Button variant="subtle" color="red" size="xs" onClick={() => void revoke(link)}>
                  {t("links.revoke")}
                </Button>
              )}
            </Group>
          ))}
        </Stack>
      )}
      {editable && (
        <Group justify="space-between">
          <Switch
            label={t("links.editable")}
            description={t("links.editableText")}
            checked={editing}
            onChange={(event) => setEditing(event.currentTarget.checked)}
          />
          <Button leftSection={<IconLink size={16} />} loading={creating} onClick={() => void create()}>
            {t("links.create")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
