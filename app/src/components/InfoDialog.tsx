import { Anchor, Badge, Group, List, Loader, Modal, Stack, Table, Tabs, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { CREDITS, LICENSE, type Component } from "../credits";
import { desktop } from "../desktop";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import { formatSize } from "../i18n/size";
import { ShortcutsList } from "../shortcuts/ShortcutsDialog";
import { listPages } from "../store/pages";
import { loadServerConfig } from "../store/serverConfig";
import { listSpaces } from "../store/spaces";
import { useLocalQuery } from "../store/useStore";
import { spaceLabel } from "./spaceName";

/**
 * The app's information, from the sidebar's foot: the server (its address and version, and what its config.php
 * allows), the account's spaces (its role in each, their pages), every keyboard shortcut, and Sodeli's licence with the
 * third-party projects it's made of and made with (credits.ts), as PDFLion's About panel lists them.
 */
export function InfoDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title={t("info.title")} size="lg">
      <Tabs defaultValue="server" keepMounted={false}>
        <Tabs.List mb="md">
          <Tabs.Tab value="server">{t("info.server")}</Tabs.Tab>
          <Tabs.Tab value="spaces">{t("info.spaces")}</Tabs.Tab>
          <Tabs.Tab value="shortcuts">{t("shortcuts.title")}</Tabs.Tab>
          <Tabs.Tab value="licenses">{t("info.licenses")}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="server">
          <ServerInfo />
        </Tabs.Panel>
        <Tabs.Panel value="spaces">
          <SpacesInfo />
        </Tabs.Panel>
        <Tabs.Panel value="shortcuts">
          <ShortcutsList />
        </Tabs.Panel>
        <Tabs.Panel value="licenses">
          <Licenses />
        </Tabs.Panel>
      </Tabs>
    </Modal>
  );
}

function ServerInfo() {
  const config = useLocalQuery(loadServerConfig, []);
  // The version as the server says now: null while asked, "" when it can't be reached.
  const [version, setVersion] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(desktop ? null : window.location.origin);
  useEffect(() => {
    const controller = new AbortController();
    api.health(controller.signal).then(
      (health) => setVersion(health.version),
      () => !controller.signal.aborted && setVersion(""),
    );
    if (desktop) void desktop.server.get().then((server) => setAddress(server.url ?? ""));
    return () => controller.abort();
  }, []);
  const rows: [string, React.ReactNode][] = [
    [t("info.address"), address ?? <Loader size="xs" />],
    [t("info.version"), version === null ? <Loader size="xs" /> : version === "" ? t("info.unreachable") : version],
    [
      t("info.largestFile"),
      config?.files.maxFileBytes == null ? t("info.noLimit") : formatSize(config.files.maxFileBytes),
    ],
    [t("info.room"), config?.files.room == null ? t("info.noLimit") : formatSize(config.files.room)],
    [t("info.reminders"), config?.reminders ? t("info.on") : t("info.off")],
  ];
  return <InfoTable rows={rows} data="server" />;
}

function SpacesInfo() {
  const spaces = useLocalQuery(
    async (store) =>
      Promise.all(
        (await listSpaces(store)).map(async (space) => ({
          space,
          pages: (await listPages(store, space.id)).filter((page) => !page.deleted).length,
        })),
      ),
    [],
  );
  if (!spaces) return <Loader size="sm" />;
  return (
    <InfoTable
      data="spaces"
      rows={spaces.map(({ space, pages }) => [
        spaceLabel(space),
        <Group key={space.id} gap="xs" justify="flex-end" wrap="nowrap">
          <Text size="sm" c="dimmed">
            {pages === 1 ? t("info.pagesOne") : t("info.pages", { count: pages })}
          </Text>
          <Badge variant="light" color="gray" tt="none" fw={500}>
            {t(`members.${space.role}` as TextId)}
          </Badge>
        </Group>,
      ])}
    />
  );
}

function InfoTable({ rows, data }: { rows: [string, React.ReactNode][]; data: string }) {
  return (
    <Table verticalSpacing={6} data-info={data}>
      <Table.Tbody>
        {rows.map(([label, value]) => (
          <Table.Tr key={label}>
            <Table.Td>
              <Text size="sm">{label}</Text>
            </Table.Td>
            <Table.Td style={{ textAlign: "right" }}>
              <Text size="sm" component="div">
                {value}
              </Text>
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function Licenses() {
  return (
    <Stack gap="lg" data-info="licenses">
      <Text size="sm">{withLink(t("credits.license", { license: "\u0000" }), LICENSE.name, LICENSE.url)}</Text>
      {CREDITS.map(({ heading, of, components }, index) => (
        <div key={index}>
          <Title order={4} size="sm" mb={6}>
            {t(heading, of ? { name: of } : {})}
          </Title>
          <List size="sm" spacing={2}>
            {components.map((component) => (
              <List.Item key={component.url + component.name}>
                <Credit component={component} />
              </List.Item>
            ))}
          </List>
        </div>
      ))}
    </Stack>
  );
}

/** "pdfmake by Bartek Pampuch (MIT)", its name the link. */
function Credit({ component: { name, by, license, url } }: { component: Component }) {
  const text = by ? t("credits.by", { name: "\u0000", by }) : "\u0000";
  return (
    <>
      {withLink(text, name, url)}
      {license && (
        <Text span size="sm" c="dimmed">
          {` (${license})`}
        </Text>
      )}
    </>
  );
}

/** A text with a link where it holds "\u0000", so that each language puts the link where its words want it. */
function withLink(text: string, label: string, url: string) {
  const [before, after] = text.split("\u0000");
  return (
    <>
      {before}
      <Anchor href={url} target="_blank" rel="noopener noreferrer" inherit>
        {label}
      </Anchor>
      {after}
    </>
  );
}
