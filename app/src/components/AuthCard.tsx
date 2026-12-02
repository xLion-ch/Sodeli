import { Center, Group, Paper, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import { IconNotebook } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { plusSafeArea } from "../safeArea";

/** The frame of the screens before the app: setup, login, invitations; wider for the installer's steps. */
export function AuthCard({
  title,
  text,
  wide = false,
  children,
}: {
  title: string;
  text?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <Center
      mih="100vh"
      p="md"
      style={{
        paddingTop: plusSafeArea("var(--mantine-spacing-md)", "top"),
        paddingBottom: plusSafeArea("var(--mantine-spacing-md)", "bottom"),
      }}
    >
      <Stack w="100%" maw={wide ? 560 : 420} gap="lg">
        <Group gap="sm" justify="center">
          <ThemeIcon size={40} radius="xl" variant="light">
            <IconNotebook size={24} stroke={1.5} />
          </ThemeIcon>
          <Title order={2}>Sodeli</Title>
        </Group>
        <Paper withBorder p="xl" shadow="sm">
          <Stack gap="md">
            <div>
              <Title order={3}>{title}</Title>
              {text && (
                <Text c="dimmed" size="sm" mt={4}>
                  {text}
                </Text>
              )}
            </div>
            {children}
          </Stack>
        </Paper>
      </Stack>
    </Center>
  );
}
