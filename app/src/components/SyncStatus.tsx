import { ActionIcon, Group, Loader, Tooltip } from "@mantine/core";
import {
  IconCloudCheck,
  IconCloudExclamation,
  IconCloudOff,
  IconCloudUpload,
  IconDatabaseExclamation,
  IconInfoCircle,
  IconListCheck,
  IconLock,
} from "@tabler/icons-react";
import { useState } from "react";
import { useDisclosure } from "@mantine/hooks";
import { t } from "../i18n";
import { timeAgo } from "../i18n/time";
import { changeAccountSettings, loadAccountSettings } from "../store/accountSettings";
import { useLocalQuery, useStore, useSyncer, useSyncStatus } from "../store/useStore";
import { useShortcut } from "../shortcuts/useShortcut";
import { KeyDialog } from "./encryption/KeyDialog";
import { InfoDialog } from "./InfoDialog";

/**
 * The foot of the sidebar: where the sync stands on the left, as an icon whose message shows as the pointer rests on
 * it; on the right, completed tasks shown or hidden in pages (Mod+Shift+X), and the app's information.
 */
export function SidebarFooter() {
  const store = useStore();
  const settings = useLocalQuery(loadAccountSettings, []);
  const [info, { open: openInfo, close: closeInfo }] = useDisclosure();
  const hidden = settings?.hideCompletedTasks ?? false;
  const toggle = () => void changeAccountSettings(store, { hideCompletedTasks: !hidden });
  useShortcut("toggleCompletedTasks", toggle, settings !== undefined);
  const label = hidden ? t("preferences.showCompletedTasks") : t("preferences.hideCompletedTasksShort");
  return (
    <Group justify="space-between" gap={4} wrap="nowrap" data-sidebar-footer>
      <SyncStatus />
      <Group gap={4} wrap="nowrap">
        <Tooltip label={label} withArrow>
          <ActionIcon
            variant={hidden ? "light" : "subtle"}
            color={hidden ? undefined : "gray"}
            aria-label={t("preferences.hideCompletedTasks")}
            aria-pressed={hidden}
            onClick={toggle}
            data-hide-completed
          >
            <IconListCheck size={18} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("info.title")} withArrow>
          <ActionIcon variant="subtle" color="gray" aria-label={t("info.title")} onClick={openInfo}>
            <IconInfoCircle size={18} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <InfoDialog opened={info} onClose={closeInfo} />
    </Group>
  );
}

/**
 * Where the sync stands: synced, changes waiting, no room on the server for files, encrypted spaces waiting for the
 * key, offline or failed, as an icon, which says so as the pointer rests on it, and is named so. Clicking it syncs
 * now, or asks for the key. Nothing waits for it: every change is saved on the device first.
 */
export function SyncStatus() {
  const syncer = useSyncer();
  const status = useSyncStatus();
  const [asking, setAsking] = useState(false);

  const { color, icon, label, hint } = (() => {
    switch (status.kind) {
      case "syncing":
        return { color: "gray", icon: <Loader size={14} />, label: t("sync.syncing"), hint: null };
      case "synced":
        return {
          color: "teal",
          icon: <IconCloudCheck size={18} />,
          label: t("sync.synced"),
          hint: status.lastSynced
            ? t("sync.syncedAt", { time: timeAgo(new Date(status.lastSynced).toISOString()) })
            : null,
        };
      case "waiting":
        return {
          color: "blue",
          icon: <IconCloudUpload size={18} />,
          label: status.pending === 1 ? t("sync.waitingOne") : t("sync.waiting", { count: String(status.pending) }),
          hint: null,
        };
      case "full":
        return {
          color: "orange",
          icon: <IconDatabaseExclamation size={18} />,
          label: t("sync.full"),
          hint: status.noRoom === 1 ? t("sync.fullHintOne") : t("sync.fullHint", { count: String(status.noRoom) }),
        };
      case "locked":
        return {
          color: "orange",
          icon: <IconLock size={18} />,
          label: t("sync.locked"),
          hint: t("sync.lockedHint"),
        };
      case "offline":
        return {
          color: "orange",
          icon: <IconCloudOff size={18} />,
          label: t("sync.offline"),
          hint: t("sync.offlineHint"),
        };
      case "error":
        return {
          color: "red",
          icon: <IconCloudExclamation size={18} />,
          label: t("sync.error"),
          hint: t("sync.errorHint"),
        };
    }
  })();

  return (
    <>
      <Tooltip
        label={[label + ".", hint, status.kind === "locked" ? null : t("sync.now")].filter(Boolean).join(" ")}
        multiline
        w={260}
        withArrow
        position="top-start"
      >
        <ActionIcon
          variant="subtle"
          color={color}
          aria-label={label}
          onClick={() => (status.kind === "locked" ? setAsking(true) : void syncer.sync())}
          data-sync={status.kind}
        >
          {icon}
        </ActionIcon>
      </Tooltip>
      <KeyDialog opened={asking} onClose={() => setAsking(false)} />
    </>
  );
}
