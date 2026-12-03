import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Checkbox,
  CopyButton,
  Group,
  Loader,
  Modal,
  Paper,
  PasswordInput,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { DatePickerInput, type DateValue } from "@mantine/dates";
import { IconAlertCircle, IconCheck, IconCopy, IconLink, IconLock } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, ApiError, LINK_OPTIONS_API, LINK_PASSWORD_MIN, type LinkOptions, type ShareLink } from "../api/client";
import { language, t } from "../i18n";
import { dayOf, endOfDay, localDay, today } from "./linkDates";
import { timeAgo } from "../i18n/time";
import { canSealAgain, isPageSealed, makePagePlain, sealPageAgain } from "./encryption/plain";
import { PlainConfirm, SealAgainOffer } from "./encryption/PlainConfirm";
import { formError } from "./formErrors";
import { useStore, useSyncer } from "../store/useStore";

/**
 * A page's links: whoever has one sees the page and its subpages without an account (SharedScreen), and edits them
 * too where the link was made editable (off unless chosen). The space's owners and editors make them, and revoke
 * them; a link shows once, as it's made, since the server keeps only its hash. From API level 3 on
 * (LINK_OPTIONS_API), a link may end on a day and ask for a password, both optional, and both can be changed later.
 * It needs the server. A page of an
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
  // When the list came, which tells the links that ended from the others.
  const [loadedAt, setLoadedAt] = useState(0);
  const [created, setCreated] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sealable, setSealable] = useState(false);
  // Whether the server takes a link's end and password (LINK_OPTIONS_API): an older one would make it without them.
  const [options, setOptions] = useState(false);
  const [ends, setEnds] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  // The link whose end and password are being changed.
  const [changing, setChanging] = useState<number | null>(null);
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
        setLoadedAt(Date.now());
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [space, page, loads]);

  useEffect(() => {
    const controller = new AbortController();
    api.health(controller.signal).then(
      (health) => setOptions((health.api ?? 0) >= LINK_OPTIONS_API),
      () => {},
    );
    return () => controller.abort();
  }, []);

  const create = async (plainNow = false) => {
    if (options && password !== "" && password.length < LINK_PASSWORD_MIN) {
      return setPasswordError(t("form.passwordShort", { min: LINK_PASSWORD_MIN }));
    }
    setPasswordError(null);
    if (!plainNow && (await isPageSealed(store, space, page))) return setConfirming(true);
    setCreating(true);
    setSealable(false);
    try {
      if (plainNow) await makePagePlain(store, syncer, space, page);
      const chosen: LinkOptions = options
        ? { expiresAt: ends ? endOfDay(ends) : null, password: password === "" ? null : password }
        : {};
      setCreated((await api.createLink(space, page, editing, chosen)).url);
      setConfirming(false);
      setError(null);
      setEnds(null);
      setPassword("");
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
            <Stack key={link.id} gap="xs" data-link={link.id}>
              <Group justify="space-between" wrap="nowrap">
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
                  {link.expiresAt && <EndBadge expiresAt={link.expiresAt} now={loadedAt} />}
                  {link.protected && (
                    <Badge size="sm" variant="light" color="gray" leftSection={<IconLock size={12} />}>
                      {t("links.password")}
                    </Badge>
                  )}
                </Group>
                {editable && (
                  <Group gap={4} wrap="nowrap">
                    {options && (
                      <Button
                        variant="subtle"
                        size="xs"
                        onClick={() => setChanging(changing === link.id ? null : link.id)}
                      >
                        {t("links.edit")}
                      </Button>
                    )}
                    <Button variant="subtle" color="red" size="xs" onClick={() => void revoke(link)}>
                      {t("links.revoke")}
                    </Button>
                  </Group>
                )}
              </Group>
              {changing === link.id && (
                <LinkEditor
                  space={space}
                  link={link}
                  onDone={() => {
                    setChanging(null);
                    setLoads((count) => count + 1);
                  }}
                />
              )}
            </Stack>
          ))}
        </Stack>
      )}
      {editable && (
        <Stack gap="sm">
          {options && (
            <Group grow align="flex-start">
              <DatePickerInput
                label={t("links.expires")}
                description={t("links.expiresText")}
                clearable
                minDate={today()}
                value={ends}
                onChange={(value) => setEnds(asDay(value))}
              />
              <PasswordInput
                label={t("links.password")}
                description={t("links.passwordText", { min: LINK_PASSWORD_MIN })}
                autoComplete="new-password"
                value={password}
                error={passwordError}
                onChange={(event) => setPassword(event.currentTarget.value)}
              />
            </Group>
          )}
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
        </Stack>
      )}
    </Stack>
  );
}

/** When a link ends, or that it ended. */
function EndBadge({ expiresAt, now }: { expiresAt: string; now: number }) {
  if (Date.parse(expiresAt) <= now) {
    return (
      <Badge size="sm" variant="light" color="red">
        {t("links.ended")}
      </Badge>
    );
  }
  const day = new Date(Date.parse(expiresAt) - 1).toLocaleDateString(language, { dateStyle: "medium" });
  return (
    <Badge size="sm" variant="light" color="gray">
      {t("links.until", { date: day })}
    </Badge>
  );
}

/**
 * A link's end and password, changed: a new day, or none; a new password, the same (left empty), or none. A new
 * password, or none, ends every unlock, so whoever typed the old one is asked again.
 */
function LinkEditor({ space, link, onDone }: { space: string; link: ShareLink; onDone: () => void }) {
  const before = link.expiresAt ? dayOf(link.expiresAt) : null;
  const [ends, setEnds] = useState<string | null>(before);
  const [asks, setAsks] = useState(link.protected ?? false);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const changes: LinkOptions = {};
    if (ends !== before) changes.expiresAt = ends ? endOfDay(ends) : null;
    if (!asks && link.protected) changes.password = null;
    if (asks && (password !== "" || !link.protected)) {
      if (password.length < LINK_PASSWORD_MIN) {
        return setPasswordError(t("form.passwordShort", { min: LINK_PASSWORD_MIN }));
      }
      changes.password = password;
    }
    setPasswordError(null);
    setSaving(true);
    try {
      if (Object.keys(changes).length > 0) await api.updateLink(space, link.id, changes);
      onDone();
    } catch (caught) {
      setError(formError(caught).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Paper withBorder p="sm" data-link-editor>
      <Stack gap="sm">
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <DatePickerInput
          label={t("links.expires")}
          description={t("links.expiresText")}
          clearable
          minDate={today()}
          value={ends}
          onChange={(value) => setEnds(asDay(value))}
        />
        <Checkbox
          label={t("links.askPassword")}
          checked={asks}
          onChange={(event) => setAsks(event.currentTarget.checked)}
        />
        {asks && (
          <PasswordInput
            label={link.protected ? t("links.newPassword") : t("links.password")}
            description={
              link.protected ? t("links.newPasswordText") : t("links.passwordText", { min: LINK_PASSWORD_MIN })
            }
            autoComplete="new-password"
            value={password}
            error={passwordError}
            onChange={(event) => setPassword(event.currentTarget.value)}
          />
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" size="xs" onClick={onDone}>
            {t("common.cancel")}
          </Button>
          <Button size="xs" loading={saving} onClick={() => void save()}>
            {t("links.save")}
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}

/** A date picker's value as a day: Mantine gives "YYYY-MM-DD", a Date where set as one. */
function asDay(value: DateValue): string | null {
  return value instanceof Date ? localDay(value) : value;
}
