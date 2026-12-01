import { ActionIcon, Button, Group, Modal, NavLink, Popover, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconHistory, IconRestore, IconTrash, IconTrashX } from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../i18n";
import { timeAgo } from "../i18n/time";
import { type Page, purgePage, restorePage, trashedPages } from "../store/pages";
import { useStore } from "../store/useStore";
import { History } from "./History";
import { PageIcon } from "./PageIcon";
import { pageTitle } from "./pageTitle";
import { RestoreVersionButton } from "./RestoreVersionButton";

/**
 * The space's trash, under its page tree: the pages moved into it, each of which can be restored as it was deleted, or
 * from its history, as one of its versions, or deleted for good. A reader of the space only looks.
 */
export function TrashButton({ space, pages, editable }: { space: string; pages: Page[]; editable: boolean }) {
  const store = useStore();
  const [opened, { open, close }] = useDisclosure();
  const trashed = trashedPages(pages);
  // The page whose history is open, from the trash.
  const [historyOf, setHistoryOf] = useState<Page | null>(null);

  return (
    <>
      <NavLink
        component="button"
        label={t("trash.title")}
        leftSection={<IconTrash size={16} stroke={1.5} />}
        rightSection={
          trashed.length ? (
            <Text size="xs" c="dimmed">
              {trashed.length}
            </Text>
          ) : null
        }
        onClick={open}
        py={6}
        style={{ borderRadius: "var(--mantine-radius-sm)" }}
      />
      <Modal opened={opened} onClose={close} title={t("trash.title")}>
        {trashed.length === 0 ? (
          <Text c="dimmed" size="sm">
            {t("trash.empty")}
          </Text>
        ) : (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              {t("trash.text")}
            </Text>
            {trashed.map((page) => (
              <Group key={page.id} justify="space-between" wrap="nowrap" data-trashed={page.id}>
                <div style={{ minWidth: 0 }}>
                  <Group gap={6} wrap="nowrap">
                    <PageIcon icon={page.icon} database={page.kind === "database"} />
                    <Text size="sm" fw={500} truncate>
                      {pageTitle(page)}
                    </Text>
                  </Group>
                  {page.deletedAt !== null && (
                    <Text size="xs" c="dimmed">
                      {t("trash.deletedAt", { time: timeAgo(new Date(page.deletedAt).toISOString()) })}
                    </Text>
                  )}
                </div>
                <Group gap={4} wrap="nowrap">
                  <Button
                    variant="subtle"
                    color="gray"
                    size="xs"
                    leftSection={<IconHistory size={14} />}
                    onClick={() => setHistoryOf(page)}
                    aria-label={t("trash.historyOf", { title: pageTitle(page) })}
                  >
                    {t("history.open")}
                  </Button>
                  {editable && (
                    <Button
                      variant="light"
                      size="xs"
                      leftSection={<IconRestore size={14} />}
                      onClick={() => void restorePage(store, space, page.id)}
                      aria-label={t("trash.restorePage", { title: pageTitle(page) })}
                    >
                      {t("trash.restore")}
                    </Button>
                  )}
                  {editable && <PurgeButton space={space} page={page} />}
                </Group>
              </Group>
            ))}
          </Stack>
        )}
      </Modal>
      {historyOf && (
        <History
          space={space}
          page={historyOf.id}
          opened
          onClose={() => setHistoryOf(null)}
          actions={
            editable
              ? (_version, snapshot) => (
                  <RestoreVersionButton
                    space={space}
                    page={historyOf.id}
                    snapshot={snapshot}
                    inTrash
                    onDone={() => {
                      setHistoryOf(null);
                      close();
                    }}
                  />
                )
              : undefined
          }
        />
      )}
    </>
  );
}

/** Deletes a page in the trash for good, with its subpages, once confirmed. */
function PurgeButton({ space, page }: { space: string; page: Page }) {
  const store = useStore();
  const [opened, setOpened] = useState(false);
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-end" width={280} shadow="md" withArrow>
      <Popover.Target>
        <ActionIcon
          variant="subtle"
          color="red"
          aria-label={t("trash.purgePage", { title: pageTitle(page) })}
          onClick={() => setOpened((open) => !open)}
        >
          <IconTrashX size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Text size="sm">{t("trash.purgeConfirm", { title: pageTitle(page) })}</Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" size="xs" onClick={() => setOpened(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              color="red"
              size="xs"
              onClick={() => {
                setOpened(false);
                void purgePage(store, space, page.id);
              }}
            >
              {t("trash.purge")}
            </Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
