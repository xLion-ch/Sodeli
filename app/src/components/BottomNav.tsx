import { Group, Text, UnstyledButton } from "@mantine/core";
import { IconCheckbox, IconHome, IconPlus, IconSearch } from "@tabler/icons-react";
import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { t } from "../i18n";
import { openSearch } from "./searchOpener";

/**
 * The installed web app's bar at the foot of a phone's screen, above the Home indicator: Home, Search, Tasks and a
 * new page (NewPageScreen), in place of the tabs.
 */
export function BottomNav() {
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  return (
    <Group h="100%" gap={0} wrap="nowrap" justify="space-around" role="navigation" aria-label={t("nav.bottom")}>
      <Item label={t("tabs.home")} icon={<IconHome size={22} />} to="/" active={pathname === "/"} />
      <Item label={t("search.title")} icon={<IconSearch size={22} />} onClick={openSearch} />
      <Item label={t("tasks.title")} icon={<IconCheckbox size={22} />} to="/tasks" active={pathname === "/tasks"} />
      <Item label={t("pages.create")} icon={<IconPlus size={22} />} to="/new" />
    </Group>
  );
}

function Item({
  label,
  icon,
  to,
  active = false,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  to?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      {icon}
      <Text size="xs" lh={1.2} fw={active ? 600 : undefined}>
        {label}
      </Text>
    </>
  );
  const style = {
    flex: 1,
    height: "100%",
    display: "flex",
    flexDirection: "column" as const,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    color: active ? "var(--mantine-primary-color-filled)" : "var(--mantine-color-dimmed)",
  };
  return to ? (
    <UnstyledButton
      renderRoot={(props) => <Link to={to} {...props} />}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      style={style}
    >
      {content}
    </UnstyledButton>
  ) : (
    <UnstyledButton aria-label={label} onClick={onClick} style={style}>
      {content}
    </UnstyledButton>
  );
}
