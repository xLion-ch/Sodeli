import { Affix, Button, Group, Notification, Text } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../i18n";
import { useNewerPage } from "../pageUpdate";
import { plusSafeArea } from "../safeArea";

/**
 * In the web app, once the service worker has a newer build than the one running (pageUpdate.ts): reload for it, or
 * close the notice and get it on the next start. Rendered once, at the root.
 */
export function PageUpdateNotice() {
  const newer = useNewerPage();
  const [closed, setClosed] = useState(false);
  if (!newer || closed) return null;

  return (
    <Affix
      position={{ bottom: plusSafeArea("var(--mantine-spacing-md)", "bottom"), right: "var(--mantine-spacing-md)" }}
    >
      <Notification
        icon={<IconRefresh size={18} />}
        color="teal"
        onClose={() => setClosed(true)}
        closeButtonProps={{ "aria-label": t("pageUpdate.later") }}
        maw="calc(100vw - 2 * var(--mantine-spacing-md))"
        withBorder
        data-page-update
      >
        <Group gap="sm" wrap="nowrap" justify="space-between">
          <Text size="sm">{t("pageUpdate.ready")}</Text>
          <Button size="compact-sm" variant="light" onClick={() => window.location.reload()}>
            {t("pageUpdate.reload")}
          </Button>
        </Group>
      </Notification>
    </Affix>
  );
}
