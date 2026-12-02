import {
  Alert,
  Badge,
  Box,
  Center,
  Drawer,
  Group,
  Loader,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconCloudOff, IconHistory } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { openSnapshot } from "../crypto/files";
import { loadKeys } from "../crypto/keyStore";
import { api } from "../api/client";
import { CellChanges, VersionCells } from "../database/VersionCells";
import { ReadOnlyBlocks } from "../editor/ReadOnlyBlocks";
import { PageIcon } from "./PageIcon";
import { language, t } from "../i18n";
import type { LocalStore } from "../store/store";
import { useLocalQuery, useStore } from "../store/useStore";
import { type BlockChange, diffVersions } from "../store/versionDiff";
import { keepListed, keepSnapshot, localVersion, localVersions, type Snapshot, type Version } from "../store/versions";

const dateTime = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });

/**
 * A page's history, in a drawer: its versions, the newest first, with when, by whom and on which device each was
 * made, and the one chosen shown as the page was then, or as what changed since the version before. The list is the
 * device's, brought up to date from the server when it can be reached; a version's snapshot is fetched when it's
 * first shown, and kept on the device.
 */
export function History({
  space,
  page,
  opened,
  onClose,
  actions,
}: {
  space: string;
  page: string;
  opened: boolean;
  onClose: () => void;
  /** What can be done with the version shown, such as restoring it. */
  actions?: (version: Version, snapshot: Snapshot) => ReactNode;
}) {
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="right"
      size="xl"
      title={
        <Group gap="xs">
          <IconHistory size={18} />
          <Text fw={600}>{t("history.title")}</Text>
        </Group>
      }
    >
      {opened && <HistoryPanel space={space} page={page} onClose={onClose} actions={actions} />}
    </Drawer>
  );
}

function HistoryPanel({
  space,
  page,
  onClose,
  actions,
}: {
  space: string;
  page: string;
  onClose: () => void;
  actions?: (version: Version, snapshot: Snapshot) => ReactNode;
}) {
  const store = useStore();
  const versions = useLocalQuery((store) => localVersions(store, space, page), [space, page]);
  const [offline, setOffline] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .pageVersions(space, page, controller.signal)
      .then(({ versions: listed }) => keepListed(store, space, page, listed))
      .then(
        () => setOffline(false),
        () => {
          if (!controller.signal.aborted) setOffline(true);
        },
      );
    return () => controller.abort();
  }, [store, space, page]);

  if (!versions) return null;
  if (versions.length === 0) {
    return (
      <Text c="dimmed" size="sm">
        {t("history.empty")}
      </Text>
    );
  }
  const index = Math.max(
    0,
    versions.findIndex((version) => version.id === chosen),
  );
  const version = versions[index]!;

  return (
    <Group align="flex-start" gap="md" wrap="nowrap">
      <ScrollArea.Autosize mah="calc(100dvh - 100px)" w={220} style={{ flexShrink: 0 }}>
        <Stack gap={2} role="listbox" aria-label={t("history.versions")}>
          {offline && (
            <Text size="xs" c="dimmed" mb="xs">
              {t("history.offline")}
            </Text>
          )}
          {versions.map((item, i) => (
            <UnstyledButton
              key={item.id}
              role="option"
              aria-selected={i === index}
              onClick={() => setChosen(item.id)}
              p="xs"
              style={{
                borderRadius: "var(--mantine-radius-sm)",
                background: i === index ? "var(--mantine-color-default-hover)" : undefined,
              }}
            >
              <Text size="sm" fw={500}>
                {dateTime.format(item.madeAt)}
              </Text>
              <Text size="xs" c="dimmed">
                {item.pending ? t("history.thisDevice") : [item.author, item.device].filter(Boolean).join(" · ")}
              </Text>
              {item.pending && (
                <Badge size="xs" variant="light" color="gray" mt={4}>
                  {t("history.notUploaded")}
                </Badge>
              )}
            </UnstyledButton>
          ))}
        </Stack>
      </ScrollArea.Autosize>
      <Box style={{ flex: 1, minWidth: 0 }}>
        <VersionShown
          key={version.id}
          store={store}
          version={version}
          previous={versions[index + 1] ?? null}
          onClose={onClose}
          actions={actions}
        />
      </Box>
    </Group>
  );
}

/** A version's snapshot, from the device or else fetched; null if it can't be had now, undefined while it loads. */
function useSnapshot(store: LocalStore, version: Version | null): Snapshot | null | undefined {
  const [fetched, setFetched] = useState<{ id: string; snapshot: Snapshot | null }>();
  const id = version?.id ?? null;
  const space = version?.space ?? null;
  const known = version?.snapshot ?? null;

  useEffect(() => {
    if (id === null || space === null || known !== null) return;
    const controller = new AbortController();
    void (async () => {
      const cached = await localVersion(store, space, id);
      if (cached?.snapshot) return setFetched({ id, snapshot: cached.snapshot });
      try {
        const answer = await api.version(space, id, controller.signal);
        // One of an encrypted page's is sealed: opened with this device's key, or not at all.
        const snapshot = (await openSnapshot(
          await loadKeys(store),
          space,
          id,
          answer.page,
          answer.snapshot,
        )) as Snapshot | null;
        if (snapshot === null) return setFetched({ id, snapshot: null });
        await keepSnapshot(store, space, id, snapshot);
        setFetched({ id, snapshot });
      } catch {
        if (!controller.signal.aborted) setFetched({ id, snapshot: null });
      }
    })();
    return () => controller.abort();
  }, [store, space, id, known]);

  if (version === null) return null;
  if (known !== null) return known;
  return fetched?.id === id ? fetched.snapshot : undefined;
}

function VersionShown({
  store,
  version,
  previous,
  onClose,
  actions,
}: {
  store: LocalStore;
  version: Version;
  previous: Version | null;
  onClose: () => void;
  actions?: (version: Version, snapshot: Snapshot) => ReactNode;
}) {
  const navigate = useNavigate();
  const [view, setView] = useState<"page" | "changes">("page");
  const snapshot = useSnapshot(store, version);
  const before = useSnapshot(store, previous);

  if (snapshot === undefined) {
    return (
      <Center p="xl">
        <Loader size="sm" />
      </Center>
    );
  }
  if (snapshot === null) {
    return (
      <Alert color="gray" icon={<IconCloudOff />}>
        {t("history.unavailable")}
      </Alert>
    );
  }

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="nowrap">
        <SegmentedControl
          size="xs"
          value={view}
          onChange={(value) => setView(value as "page" | "changes")}
          data={[
            { value: "page", label: t("history.page") },
            { value: "changes", label: t("history.changes") },
          ]}
        />
        {actions?.(version, snapshot)}
      </Group>
      {view === "page" ? (
        <Stack gap="xs" data-version-page>
          <Group gap="sm" wrap="nowrap">
            {snapshot.icon && <PageIcon icon={snapshot.icon} size={40} />}
            <Title order={2}>{snapshot.title.trim() === "" ? t("pages.untitled") : snapshot.title}</Title>
          </Group>
          <VersionCells space={version.space} page={version.page} snapshot={snapshot} />
          <Box mx={-54}>
            <ReadOnlyBlocks
              space={version.space}
              blocks={snapshot.blocks}
              onOpenPage={(target) => {
                onClose();
                void navigate({ to: "/spaces/$space/pages/$page", params: { space: version.space, page: target } });
              }}
            />
          </Box>
        </Stack>
      ) : before === undefined && previous !== null ? (
        <Center p="xl">
          <Loader size="sm" />
        </Center>
      ) : (
        <Changes
          space={version.space}
          page={version.page}
          before={before ?? null}
          after={snapshot}
          first={previous === null}
        />
      )}
    </Stack>
  );
}

const COLORS: Record<BlockChange["kind"], string> = { added: "green", removed: "red", changed: "yellow" };

/** What changed since the version before, block by block. */
function Changes({
  space,
  page,
  before,
  after,
  first,
}: {
  space: string;
  page: string;
  before: Snapshot | null;
  after: Snapshot;
  first: boolean;
}) {
  const diff = diffVersions(before, after);
  if (diff.same) {
    return (
      <Text size="sm" c="dimmed">
        {t("history.noChanges")}
      </Text>
    );
  }
  return (
    <Stack gap="xs" data-version-changes>
      {first && (
        <Text size="sm" c="dimmed">
          {t("history.first")}
        </Text>
      )}
      {diff.title && !first && (
        <Text size="sm">{t("history.titleChanged", { before: diff.title.before, after: diff.title.after })}</Text>
      )}
      {diff.icon && !first && <Text size="sm">{t("history.iconChanged")}</Text>}
      {!first && <CellChanges space={space} page={page} before={before} after={after} changed={diff.cells} />}
      {diff.blocks.map((change) => (
        <Box
          key={change.id}
          data-change={change.kind}
          pl="sm"
          ml={change.depth * 20}
          py={4}
          style={{
            borderLeft: `3px solid var(--mantine-color-${COLORS[change.kind]}-filled)`,
            background: `var(--mantine-color-${COLORS[change.kind]}-light)`,
            borderRadius: "var(--mantine-radius-xs)",
          }}
        >
          <Text size="xs" c="dimmed">
            {t(`history.${change.kind}`)}
          </Text>
          {change.before !== undefined && (
            <Text size="sm" td="line-through" c="dimmed">
              {change.before || "—"}
            </Text>
          )}
          <Text size="sm" td={change.kind === "removed" ? "line-through" : undefined}>
            {change.text || "—"}
          </Text>
        </Box>
      ))}
    </Stack>
  );
}
