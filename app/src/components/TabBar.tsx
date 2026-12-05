import { ActionIcon, CloseButton, Group, Menu, ScrollArea, Text, Tooltip, UnstyledButton } from "@mantine/core";
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheckbox,
  IconHome,
  IconPhoto,
  IconPlus,
  IconSettings,
  IconSquareX,
  IconX,
} from "@tabler/icons-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { localFile } from "../store/files";
import { getPage } from "../store/pages";
import { useLocalQuery } from "../store/useStore";
import { ContextMenu } from "./ContextMenu";
import { pageTitle } from "./pageTitle";
import { PageIcon } from "./PageIcon";
import type { Tab } from "./tabs";
import type { useTabs } from "./useTabs";

/** The tabs, across the header, and a button for a new one. */
export function TabBar({ tabs }: { tabs: ReturnType<typeof useTabs> }) {
  const { state, open, show, close, move } = tabs;
  // The tab being dragged, and where it would land: before or after another.
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; side: "before" | "after" } | null>(null);
  const finish = () => {
    if (dragged && drop && drop.id !== dragged) {
      const others = state.tabs.filter((tab) => tab.id !== dragged);
      move(dragged, others.findIndex((tab) => tab.id === drop.id) + (drop.side === "after" ? 1 : 0));
    }
    setDragged(null);
    setDrop(null);
  };
  return (
    <Group gap={4} wrap="nowrap" style={{ flex: 1, minWidth: 0 }}>
      <ScrollArea type="never" style={{ minWidth: 0 }}>
        <Group gap={4} wrap="nowrap" role="tablist" aria-label={t("tabs.label")}>
          {state.tabs.map((tab, index) => (
            <TabButton
              key={tab.id}
              tab={tab}
              active={tab.id === state.active}
              closable={state.tabs.length > 1}
              onShow={() => show(tab.id)}
              onClose={() => close(tab.id)}
              onCloseOthers={() => {
                show(tab.id);
                for (const other of state.tabs) if (other.id !== tab.id) close(other.id);
              }}
              // Where dragging doesn't work: from the menu, a place at a time.
              onMoveLeft={index > 0 ? () => move(tab.id, index - 1) : undefined}
              onMoveRight={index < state.tabs.length - 1 ? () => move(tab.id, index + 1) : undefined}
              drop={drop?.id === tab.id && dragged !== tab.id ? drop.side : null}
              onDragStart={() => setDragged(tab.id)}
              onDragOver={(side) => {
                if (dragged !== null && (drop?.id !== tab.id || drop.side !== side)) setDrop({ id: tab.id, side });
              }}
              onDrop={finish}
              onDragEnd={() => {
                setDragged(null);
                setDrop(null);
              }}
            />
          ))}
        </Group>
      </ScrollArea>
      <Tooltip label={t("tabs.new")} withArrow>
        <ActionIcon variant="subtle" color="gray" aria-label={t("tabs.new")} onClick={() => open("/")}>
          <IconPlus size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

function TabButton({
  tab,
  active,
  closable,
  onShow,
  onClose,
  onCloseOthers,
  onMoveLeft,
  onMoveRight,
  drop,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  tab: Tab;
  active: boolean;
  closable: boolean;
  onShow: () => void;
  onClose: () => void;
  onCloseOthers: () => void;
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  /** Where a tab dragged over this one would land. */
  drop: "before" | "after" | null;
  onDragStart: () => void;
  onDragOver: (side: "before" | "after") => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const { icon, title } = useTabLabel(tab.path);
  // The active tab in sight, where the tabs scroll.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <ContextMenu
      items={
        closable && (
          <>
            <Menu.Item leftSection={<IconX size={16} />} onClick={onClose}>
              {t("tabs.close", { title })}
            </Menu.Item>
            <Menu.Item leftSection={<IconSquareX size={16} />} onClick={onCloseOthers}>
              {t("tabs.closeOthers")}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconArrowLeft size={16} />} disabled={!onMoveLeft} onClick={onMoveLeft}>
              {t("tabs.moveLeft")}
            </Menu.Item>
            <Menu.Item leftSection={<IconArrowRight size={16} />} disabled={!onMoveRight} onClick={onMoveRight}>
              {t("tabs.moveRight")}
            </Menu.Item>
          </>
        )
      }
      disabled={!closable}
    >
      <Group
        ref={ref}
        gap={4}
        wrap="nowrap"
        pl="xs"
        pr={closable ? 4 : "xs"}
        h={32}
        data-tab={tab.path}
        data-active={active || undefined}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", title);
          onDragStart();
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const rect = event.currentTarget.getBoundingClientRect();
          onDragOver(event.clientX < rect.left + rect.width / 2 ? "before" : "after");
        }}
        onDrop={(event) => {
          event.preventDefault();
          onDrop();
        }}
        onDragEnd={onDragEnd}
        onAuxClick={(event) => {
          if (event.button === 1 && closable) {
            event.preventDefault();
            onClose();
          }
        }}
        style={{
          flexShrink: 0,
          maxWidth: "min(220px, 45vw)",
          borderRadius: "var(--mantine-radius-md)",
          background: active ? "var(--mantine-color-default-hover)" : undefined,
          boxShadow:
            drop === "before"
              ? "inset 2px 0 0 var(--mantine-primary-color-filled)"
              : drop === "after"
                ? "inset -2px 0 0 var(--mantine-primary-color-filled)"
                : undefined,
        }}
      >
        <UnstyledButton
          role="tab"
          aria-selected={active}
          onClick={onShow}
          style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}
        >
          {icon}
          <Text size="sm" truncate fw={active ? 500 : undefined} c={active ? undefined : "dimmed"}>
            {title}
          </Text>
        </UnstyledButton>
        {closable && <CloseButton size="sm" aria-label={t("tabs.close", { title })} onClick={onClose} />}
      </Group>
    </ContextMenu>
  );
}

const PAGE_PATH = /^\/spaces\/([^/?#]+)\/pages\/([^/?#]+)/;
const FILE_PATH = /^\/spaces\/([^/?#]+)\/files\/([^/?#]+)/;

/** What a tab shows: a page's icon and title, an image's name, or the screen's. */
function useTabLabel(path: string): { icon: ReactNode; title: string } {
  const file = FILE_PATH.exec(path);
  const fileSpace = file ? decodeURIComponent(file[1]!) : null;
  const fileId = file ? decodeURIComponent(file[2]!) : null;
  const image = useLocalQuery(
    async (store) => (fileSpace && fileId ? ((await localFile(store, fileSpace, fileId))?.name ?? null) : null),
    [fileSpace, fileId],
  );
  const match = PAGE_PATH.exec(path);
  const space = match ? decodeURIComponent(match[1]!) : null;
  const id = match ? decodeURIComponent(match[2]!) : null;
  const page = useLocalQuery(
    async (store) => (space && id ? ((await getPage(store, space, id)) ?? null) : null),
    [space, id],
  );
  if (match) {
    return {
      icon: <PageIcon icon={page?.icon ?? null} database={page?.kind === "database"} />,
      title: page ? pageTitle(page) : page === null ? t("pages.missingTitle") : "",
    };
  }
  if (file) return { icon: <IconPhoto size={16} stroke={1.5} />, title: image || t("image.tab") };
  if (path.startsWith("/settings"))
    return { icon: <IconSettings size={16} stroke={1.5} />, title: t("settings.title") };
  if (path.startsWith("/tasks")) return { icon: <IconCheckbox size={16} stroke={1.5} />, title: t("tasks.title") };
  return { icon: <IconHome size={16} stroke={1.5} />, title: t("tabs.home") };
}
