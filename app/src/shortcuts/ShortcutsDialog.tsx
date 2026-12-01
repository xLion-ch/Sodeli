import { Group, Kbd, Modal, Stack, Table, Text, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Fragment } from "react";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import { format } from "./keys";
import { GROUPS, keysOf, SHORTCUTS } from "./shortcuts";
import { apple, host, useShortcut } from "./useShortcut";

/** Every keyboard shortcut, as this device's keyboard writes them: Mod+/ or Help › Keyboard Shortcuts. */
export function ShortcutsDialog() {
  const [opened, { toggle, close }] = useDisclosure();
  useShortcut("shortcuts", toggle);
  return (
    <Modal opened={opened} onClose={close} title={t("shortcuts.title")} size="lg">
      <ShortcutsList />
    </Modal>
  );
}

/** The shortcuts, by group, with this device's keys: in the dialog, and in the app's information (InfoDialog). */
export function ShortcutsList() {
  return (
    <Stack gap="lg" data-shortcuts>
      {host === "web" && (
        <Text size="sm" c="dimmed">
          {t("shortcuts.webNote")}
        </Text>
      )}
      {GROUPS.map((group) => {
        const shortcuts = SHORTCUTS.filter(
          (shortcut) => shortcut.group === group && keysOf(shortcut, host, apple).length > 0,
        );
        return (
          <Stack key={group} gap={4}>
            <Title order={5}>{t(`shortcuts.group.${group}` as TextId)}</Title>
            <Table verticalSpacing={4}>
              <Table.Tbody>
                {shortcuts.map((shortcut) => (
                  <Table.Tr key={shortcut.action}>
                    <Table.Td>
                      <Text size="sm">{t(shortcut.label)}</Text>
                    </Table.Td>
                    <Table.Td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Group gap={4} justify="flex-end" wrap="nowrap">
                        {keysOf(shortcut, host, apple).map((keys, index) => (
                          <Fragment key={keys}>
                            {index > 0 && (
                              <Text size="xs" c="dimmed">
                                /
                              </Text>
                            )}
                            <Kbd size="sm">{format(keys, apple)}</Kbd>
                          </Fragment>
                        ))}
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Stack>
        );
      })}
    </Stack>
  );
}
