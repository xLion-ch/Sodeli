import { ActionIcon, Group, NavLink, Paper, Stack, Text, Title } from "@mantine/core";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { type ReactNode, useContext } from "react";
import { t } from "../../i18n";
import { SettingsLayoutContext } from "./settingsLayout";

/**
 * One section of the settings: a title, what it's for, and its content. In a phone's list, a row that opens it; on its
 * own screen, with an arrow back to the list. A section that shows nothing isn't in the list either.
 */
export function SettingsSection({
  id,
  title,
  text,
  children,
}: {
  /** Its name in the address of its own screen, on a phone. */
  id: string;
  title: string;
  text?: string;
  children: ReactNode;
}) {
  const layout = useContext(SettingsLayoutContext);
  if (layout.kind === "list") {
    return (
      <NavLink
        component="button"
        label={title}
        rightSection={<IconChevronRight size={16} />}
        onClick={() => layout.open(id)}
        py="sm"
        data-settings-section={id}
        style={{ borderBottom: "1px solid var(--mantine-color-default-border)" }}
      />
    );
  }
  if (layout.kind === "one") {
    if (layout.id !== id) return null;
    return (
      <Stack gap="md">
        <Group gap="xs" wrap="nowrap">
          <ActionIcon variant="subtle" color="gray" size="lg" aria-label={t("settings.back")} onClick={layout.back}>
            <IconChevronLeft size={22} />
          </ActionIcon>
          <Title order={3}>{title}</Title>
        </Group>
        {text && (
          <Text size="sm" c="dimmed">
            {text}
          </Text>
        )}
        {children}
      </Stack>
    );
  }
  return (
    <Paper withBorder p="lg" data-settings-id={id}>
      <Stack gap="md">
        <div>
          <Title order={4}>{title}</Title>
          {text && (
            <Text size="sm" c="dimmed" mt={4}>
              {text}
            </Text>
          )}
        </div>
        {children}
      </Stack>
    </Paper>
  );
}
