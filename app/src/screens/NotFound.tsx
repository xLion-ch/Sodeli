import { Button, Center, Stack, Text, Title } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { t } from "../i18n";

/** Any path the router doesn't know. */
export function NotFound() {
  return (
    <Center h="100vh">
      <Stack align="center" gap="sm">
        <Title order={2}>{t("notFound.title")}</Title>
        <Text c="dimmed">{t("notFound.text")}</Text>
        <Button component={Link} to="/" variant="light" leftSection={<IconArrowLeft size={16} />}>
          {t("notFound.home")}
        </Button>
      </Stack>
    </Center>
  );
}
