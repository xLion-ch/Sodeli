import { ActionIcon, Box, Group, Menu, Stack, Text, UnstyledButton } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { IconChevronDown, IconChevronRight, IconExternalLink, IconStarOff } from "@tabler/icons-react";
import { useContext } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { t } from "../i18n";
import { listFavorites, setFavorite } from "../store/favorites";
import type { PageNode } from "../store/pages";
import { useLocalQuery, useStore } from "../store/useStore";
import { ContextMenu } from "./ContextMenu";
import { PageIcon } from "./PageIcon";
import { OpenInTab } from "./useTabs";
import { pageTitle } from "./pageTitle";

/**
 * The sidebar's favourites, of every space, above the space's pages, each with its subpages as a tree, which
 * expands as the page tree does (remembered on the device, apart from it); nothing while there are none.
 */
export function Favorites() {
  const store = useStore();
  const pages = useLocalQuery(listFavorites, []);
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const [expanded, setExpanded] = useLocalStorage<string[]>({
    key: `sodeli.favoritesExpanded.${store.name}`,
    defaultValue: [],
  });
  if (!pages || pages.length === 0) return null;
  const toggle = (key: string) =>
    setExpanded((list) => (list.includes(key) ? list.filter((item) => item !== key) : [...list, key]));

  return (
    <Box mb="md" data-favorites>
      <Text size="xs" fw={600} c="dimmed" px="xs" mb={4}>
        {t("shell.favorites")}
      </Text>
      <Stack gap={0}>
        {pages.map((page) => (
          <FavoriteRow
            key={`${page.space}/${page.id}`}
            node={page}
            depth={0}
            pathname={pathname}
            expanded={expanded}
            toggle={toggle}
          />
        ))}
      </Stack>
    </Box>
  );
}

function FavoriteRow({
  node,
  depth,
  pathname,
  expanded,
  toggle,
}: {
  node: PageNode;
  depth: number;
  pathname: string;
  expanded: string[];
  toggle: (key: string) => void;
}) {
  const store = useStore();
  const openInTab = useContext(OpenInTab);
  const key = `${node.space}/${node.id}`;
  const open = expanded.includes(key);
  const active = pathname === `/spaces/${node.space}/pages/${node.id}`;
  const items = (
    <>
      {openInTab && (
        <Menu.Item
          leftSection={<IconExternalLink size={16} />}
          onClick={() => openInTab(`/spaces/${encodeURIComponent(node.space)}/pages/${encodeURIComponent(node.id)}`)}
        >
          {t("tabs.openInTab")}
        </Menu.Item>
      )}
      {depth === 0 && (
        <Menu.Item
          leftSection={<IconStarOff size={16} />}
          onClick={() => void setFavorite(store, node.space, node.id, false)}
        >
          {t("favorites.remove")}
        </Menu.Item>
      )}
    </>
  );
  return (
    <>
      <ContextMenu items={items}>
        <Group
          gap={2}
          wrap="nowrap"
          pl={depth * 14}
          data-favorite={node.id}
          data-depth={depth}
          style={{
            borderRadius: "var(--mantine-radius-sm)",
            background: active ? "var(--mantine-primary-color-light)" : undefined,
          }}
        >
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() => toggle(key)}
            aria-label={open ? t("pages.collapse") : t("pages.expand")}
            style={{ visibility: node.children.length ? "visible" : "hidden" }}
          >
            {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          </ActionIcon>
          <UnstyledButton
            renderRoot={(props) => (
              <Link to="/spaces/$space/pages/$page" params={{ space: node.space, page: node.id }} {...props} />
            )}
            py={6}
            style={{ flex: 1, minWidth: 0 }}
          >
            <Group gap={6} wrap="nowrap">
              <PageIcon icon={node.icon} database={node.kind === "database"} />
              <Text
                size="sm"
                truncate
                fw={active ? 500 : undefined}
                c={
                  node.title.trim() === "" ? "dimmed" : active ? "var(--mantine-primary-color-light-color)" : undefined
                }
              >
                {pageTitle(node)}
              </Text>
            </Group>
          </UnstyledButton>
        </Group>
      </ContextMenu>
      {open &&
        node.children.map((child) => (
          <FavoriteRow
            key={child.id}
            node={child}
            depth={depth + 1}
            pathname={pathname}
            expanded={expanded}
            toggle={toggle}
          />
        ))}
    </>
  );
}
