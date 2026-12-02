import { Alert, Anchor, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconDownload } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { isServerTooOld } from "../api/compatibility";
import { useSession } from "../auth/session";
import { desktop } from "../desktop";
import { t } from "../i18n";
import { loadServerConfig } from "../store/serverConfig";
import { useLocalQuery } from "../store/useStore";

/**
 * Above the sidebar's footer: to an admin, a newer release the server found (GET /api/config's update), and, in the
 * desktop app, a server older than the app needs (api/compatibility.ts). The web app is the server's own, so never
 * newer than it.
 */
export function ServerNotices() {
  const session = useSession();
  const update = useLocalQuery(loadServerConfig, [])?.update ?? null;
  const [tooOld, setTooOld] = useState(false);
  const admin = session?.user.isAdmin ?? false;

  useEffect(() => {
    if (!desktop) return;
    const controller = new AbortController();
    api
      .health(controller.signal)
      .then((health) => setTooOld(isServerTooOld(health)))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  if (!tooOld && !(admin && update)) return null;

  return (
    <Stack gap="xs" pb="xs">
      {tooOld && (
        <Alert color="orange" p="xs" icon={<IconAlertTriangle size={16} />} data-server-too-old>
          <Text size="xs">{t(admin ? "notice.serverOldAdmin" : "notice.serverOld")}</Text>
        </Alert>
      )}
      {admin && update && (
        <Alert color="blue" p="xs" icon={<IconDownload size={16} />} data-server-update={update}>
          <Anchor renderRoot={(props) => <Link to="/settings" hash="server" {...props} />} size="xs">
            {t("notice.update", { version: update })}
          </Anchor>
        </Alert>
      )}
    </Stack>
  );
}
