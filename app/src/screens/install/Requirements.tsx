import { Group, Stack, Text, ThemeIcon } from "@mantine/core";
import { IconAlertTriangle, IconCheck, IconX } from "@tabler/icons-react";
import type { Requirement } from "../../api/client";
import { requirementLabel } from "./values";

const LEVELS = {
  ok: { color: "teal", icon: <IconCheck size={14} /> },
  warning: { color: "orange", icon: <IconAlertTriangle size={14} /> },
  error: { color: "red", icon: <IconX size={14} /> },
} as const;

/** What the webspace offers (Install\Requirements), each check with its level, and what was found. */
export function Requirements({ checks }: { checks: Requirement[] }) {
  return (
    <Stack gap={6}>
      {checks.map((check) => (
        <Group
          key={check.id}
          gap="xs"
          wrap="nowrap"
          align="flex-start"
          data-requirement={check.id}
          data-level={check.level}
        >
          <ThemeIcon size={20} radius="xl" variant="light" color={LEVELS[check.level].color}>
            {LEVELS[check.level].icon}
          </ThemeIcon>
          <Text size="sm" style={{ flex: 1 }}>
            {requirementLabel(check.id)}
            {check.value !== "" && (
              <Text span size="sm" c="dimmed">
                {" "}
                ({check.value})
              </Text>
            )}
          </Text>
        </Group>
      ))}
    </Stack>
  );
}
