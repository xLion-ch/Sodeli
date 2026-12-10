import {
  AppShell,
  Avatar,
  Badge,
  Burger,
  Group,
  Menu,
  NavLink,
  ScrollArea,
  Stack,
  rem,
  Text,
  UnstyledButton,
  useMantineTheme,
} from "@mantine/core";
import { useDisclosure, useLocalStorage, useMediaQuery } from "@mantine/hooks";
import { IconCheckbox, IconChevronDown, IconFileZip, IconLogout, IconSettings } from "@tabler/icons-react";
import { Link, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { requestLogout } from "../auth/logout";
import type { Session } from "../auth/session";
import { desktop } from "../desktop";
import { useExport } from "../export/useExport";
import { installed, ipadApp, phoneApp, WINDOW_CONTROLS_WIDTH } from "../installed";
import { t } from "../i18n";
import { router } from "../router";
import { plusSafeArea, safeArea, shellSafeArea } from "../safeArea";
import { startDesktopReminders } from "../reminders/desktopReminders";
import { renewPush } from "../reminders/push";
import { loadServerConfig } from "../store/serverConfig";
import { FindBar } from "../shortcuts/FindBar";
import { ShellShortcuts } from "../shortcuts/ShellShortcuts";
import { ShortcutsDialog } from "../shortcuts/ShortcutsDialog";
import { useShortcut } from "../shortcuts/useShortcut";
import { countDue, listTasks } from "../store/tasks";
import { useCurrentSpace } from "../store/useCurrentSpace";
import { dayString } from "../database/dates";
import { useLocalQuery, useStore } from "../store/useStore";
import { Favorites } from "./Favorites";
import { PageTree } from "./PageTree";
import { Search } from "./Search";
import { SpaceSwitcher } from "./SpaceSwitcher";
import { KeyGate } from "./encryption/KeyDialog";
import { ServerNotices } from "./ServerNotices";
import { SidebarFooter } from "./SyncStatus";
import { TabBar } from "./TabBar";
import { useEdgeSwipe } from "./useEdgeSwipe";
import { BottomNav } from "./BottomNav";
import { HeaderSlot } from "./headerSlot";
import { OpenInTab, useTabs } from "./useTabs";

/**
 * The app around every screen once logged in: the open pages as tabs across the header (TabBar), a sidebar for the
 * account, the search, the tasks (TasksScreen), its favourites, the space and its page tree, and the main area. On
 * narrow screens the sidebar folds away behind the header's burger; on wide ones Mod+\ hides it, and the burger brings
 * it back; on narrow ones it closes again once something opens from it, and in the installed web app, swipes from the
 * edges open it, go back or open the page's outline (useEdgeSwipe). The installed web app on a phone has no tabs but a
 * bar at the foot (BottomNav), and a page's back, title and menu in the header (HeaderSlot). The app's keyboard
 * shortcuts start here (src/shortcuts).
 */
export function Shell({ session, children }: { session: Session; children: ReactNode }) {
  const [opened, { toggle, open, close }] = useDisclosure();
  const theme = useMantineTheme();
  const wide = useMediaQuery(`(min-width: ${theme.breakpoints.sm})`) ?? true;
  // Hidden on wide screens, remembered on the device, as a convenience.
  const [hidden, setHidden] = useLocalStorage({ key: "sodeli.sidebarHidden", defaultValue: false });
  const tabs = useTabs();
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const toggleSidebar = useCallback(
    () => (wide ? setHidden((hidden) => !hidden) : toggle()),
    [wide, setHidden, toggle],
  );
  const showSidebar = useCallback(() => (wide ? setHidden(false) : open()), [wide, setHidden, open]);
  // On a narrow screen the sidebar covers the page: whatever opens from it closes it.
  useEffect(() => close(), [pathname, close]);
  // The installed web app, as apps do: a swipe from the left edge opens it (or goes back from a page below the first
  // level), one to the left closes it.
  useEdgeSwipe(installed && !wide, opened, open, close);
  // The installed web app on a phone: no tabs, which nothing would show, but a screen's own header, and a bar at the
  // foot (BottomNav).
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);

  return (
    <OpenInTab value={phoneApp ? null : tabs.open}>
      <AppShell
        header={shellSafeArea.header}
        navbar={{ width: 280, breakpoint: "sm", collapsed: { mobile: !opened, desktop: hidden } }}
        // AppShell adds the Home indicator's safe area to the bar itself. It slides away while the sidebar is open.
        footer={phoneApp ? { height: rem(50), collapsed: opened } : undefined}
        padding="md"
      >
        <AppShell.Header style={shellSafeArea.headerStyle}>
          <Group
            h="100%"
            px="md"
            // Right of the window's controls on an iPad.
            pl={ipadApp ? WINDOW_CONTROLS_WIDTH : undefined}
            gap="sm"
            wrap="nowrap"
            data-header
          >
            <Burger
              opened={wide ? !hidden : opened}
              onClick={toggleSidebar}
              hiddenFrom={hidden ? undefined : "sm"}
              size="sm"
              aria-label={t("shell.toggleSidebar")}
            />
            {phoneApp ? (
              <Group ref={setSlot} gap={4} wrap="nowrap" style={{ flex: 1, minWidth: 0 }} data-header-slot />
            ) : (
              <TabBar tabs={tabs} />
            )}
          </Group>
        </AppShell.Header>

        <AppShell.Navbar
          style={shellSafeArea.navbarStyle}
          // A link clicked to the page already open closes it too, which the path doesn't change for.
          onClickCapture={(event) => {
            if (!wide && (event.target as Element).closest("a[href]")) close();
          }}
        >
          <AppShell.Section>
            <AccountMenu session={session} />
          </AppShell.Section>
          <AppShell.Section mt="xs">
            <SpaceSwitcher />
            {/* On a phone's installed web app, the bar at the foot has Search and Tasks. */}
            <Search withLink={!phoneApp} />
            {!phoneApp && (
              <NavLink
                renderRoot={(props) => <Link to="/tasks" {...props} />}
                label={t("tasks.title")}
                leftSection={<IconCheckbox size={16} stroke={1.5} />}
                rightSection={<DueCount />}
                active={pathname === "/tasks"}
                variant="light"
                py={6}
                style={{ borderRadius: "var(--mantine-radius-sm)" }}
              />
            )}
          </AppShell.Section>
          <AppShell.Section grow component={ScrollArea} mt="md">
            <Favorites />
            <CurrentPageTree />
          </AppShell.Section>
          <AppShell.Section pt="sm">
            <ServerNotices />
            <SidebarFooter />
          </AppShell.Section>
        </AppShell.Navbar>

        <AppShell.Main
          style={
            phoneApp
              ? // Above the bar at the foot and the Home indicator below it.
                {
                  ...shellSafeArea.mainStyle,
                  paddingBottom: plusSafeArea(
                    "var(--app-shell-footer-offset, 0rem) + var(--app-shell-padding)",
                    "bottom",
                  ),
                }
              : shellSafeArea.mainStyle
          }
        >
          <HeaderSlot value={slot}>{children}</HeaderSlot>
        </AppShell.Main>
        {phoneApp && (
          <AppShell.Footer
            style={{
              // At the foot of the large viewport rather than the layout viewport's: iOS starts the Home Screen's web
              // app with a shorter layout viewport, which only grows to the screen's once the page scrolls, and the bar
              // would sit above the foot until then.
              top: `calc(100lvh - var(--app-shell-footer-height) - ${safeArea.bottom})`,
              bottom: "auto",
              paddingLeft: safeArea.left,
              paddingRight: safeArea.right,
              // AppShell slides it down by its height only, which would leave the Home indicator's part in sight.
              transform: opened ? "translateY(100%)" : undefined,
              transition: "transform 150ms ease",
            }}
            inert={opened}
          >
            <BottomNav />
          </AppShell.Footer>
        )}
        <ExportShortcut />
        <ShellShortcuts tabs={tabs} toggleSidebar={toggleSidebar} showSidebar={showSidebar} />
        <ShortcutsDialog />
        <FindBar />
        <Reminders />
        <KeyGate />
      </AppShell>
    </OpenInTab>
  );
}

/**
 * Export as Markdown, from the desktop menu's File › Export as Markdown… or Mod+Shift+E: the page shown, with its
 * subpages, or everything when no page is. Export as PDF… is the page's own (PageScreen).
 */
function ExportShortcut() {
  const exporter = useExport();
  const exportMarkdown = useCallback(() => {
    const match = /^\/spaces\/([^/]+)\/pages\/([^/]+)$/.exec(router.state.location.pathname);
    void (match ? exporter.page(match[1]!, match[2]!, true) : exporter.everything());
  }, [exporter]);
  useEffect(() => desktop?.onExport((format) => format === "markdown" && exportMarkdown()), [exportMarkdown]);
  useShortcut("exportMarkdown", exportMarkdown);
  return null;
}

/**
 * Tasks' reminders on this device: the desktop app shows them by itself; a browser that takes them tells the server
 * its subscription again, as the server's key may have changed (reminders/push.ts).
 */
function Reminders() {
  const store = useStore();
  const publicKey = useLocalQuery(loadServerConfig, [])?.reminders?.publicKey;
  useEffect(() => startDesktopReminders(store), [store]);
  useEffect(() => {
    if (publicKey !== undefined) void renewPush(publicKey).catch(() => {});
  }, [publicKey]);
  return null;
}

/** How many open tasks are due today or earlier, beside Tasks in the sidebar; nothing while none are. */
function DueCount() {
  const tasks = useLocalQuery(listTasks, []);
  const now = new Date();
  const count = tasks ? countDue(tasks, dayString(now), now.getTime()) : 0;
  if (count === 0) return null;
  return (
    <Badge
      size="sm"
      variant="light"
      color="red"
      circle={count < 10}
      aria-label={t("tasks.dueCount", { count: String(count) })}
      data-due-count
    >
      {count}
    </Badge>
  );
}

/** The current space's pages. */
function CurrentPageTree() {
  const { current } = useCurrentSpace();
  return current ? <PageTree key={current.id} space={current.id} /> : null;
}

function AccountMenu({ session }: { session: Session }) {
  const exporter = useExport();
  return (
    <Menu position="bottom-start" width="target">
      <Menu.Target>
        <UnstyledButton w="100%" p="xs" style={{ borderRadius: "var(--mantine-radius-md)" }}>
          <Group gap="sm" wrap="nowrap">
            <Avatar name={session.user.name} color="initials" size="sm" />
            <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
              <Text size="sm" fw={500} truncate>
                {session.user.name}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {session.user.email}
              </Text>
            </Stack>
            <IconChevronDown size={14} />
          </Group>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item component={Link} to="/settings" leftSection={<IconSettings size={16} />}>
          {t("settings.title")}
        </Menu.Item>
        <Menu.Item leftSection={<IconFileZip size={16} />} onClick={() => void exporter.everything()}>
          {t("export.everythingMenu")}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={<IconLogout size={16} />} onClick={() => void requestLogout()}>
          {t("auth.logout")}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
