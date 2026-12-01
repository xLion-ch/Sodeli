import { Container, NavLink, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import { IconNotebook } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useSession } from "../auth/session";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { SearchPanel } from "../components/Search";
import { spaceLabel } from "../components/spaceName";
import { t } from "../i18n";
import { timeAgo } from "../i18n/time";
import { loadAccountSettings } from "../store/accountSettings";
import { recentPages } from "../store/recent";
import { listSpaces } from "../store/spaces";
import { useLocalQuery } from "../store/useStore";

/**
 * "/": a welcome, the search across every space, and the pages last edited, as many as the account's settings say
 * (none to five).
 */
export function Home() {
  const session = useSession();
  const settings = useLocalQuery(loadAccountSettings, []);
  const count = settings?.recentPages ?? 0;
  const recent = useLocalQuery((store) => recentPages(store, count), [count]);
  const spaces = useLocalQuery(listSpaces, []);
  const names = new Map(spaces?.map((space) => [space.id, spaceLabel(space)]));

  return (
    <Container size="sm" px={0} pt="xl">
      <Stack gap="xl">
        <Stack align="center" gap="sm">
          <ThemeIcon size={64} radius="xl" variant="light">
            <IconNotebook size={36} stroke={1.5} />
          </ThemeIcon>
          <Title order={2} ta="center">
            {t("home.welcome", { name: session?.user.name ?? "" })}
          </Title>
          <Text c="dimmed" ta="center">
            {t("app.tagline")}
          </Text>
        </Stack>
        <SearchPanel inline />
        {recent && recent.length > 0 && (
          <Stack gap={4} data-recent>
            <Text size="xs" fw={600} c="dimmed" px="xs">
              {t("home.recent")}
            </Text>
            {recent.map(({ page, editedAt }) => (
              <NavLink
                key={`${page.space}/${page.id}`}
                renderRoot={(props) => (
                  <Link to="/spaces/$space/pages/$page" params={{ space: page.space, page: page.id }} {...props} />
                )}
                label={pageTitle(page)}
                c={page.title.trim() === "" ? "dimmed" : undefined}
                leftSection={<PageIcon icon={page.icon} database={page.kind === "database"} />}
                rightSection={
                  <Text size="xs" c="dimmed">
                    {(spaces?.length ?? 0) > 1 ? `${names.get(page.space) ?? ""} · ` : ""}
                    {timeAgo(new Date(editedAt).toISOString())}
                  </Text>
                }
                style={{ borderRadius: "var(--mantine-radius-sm)" }}
              />
            ))}
          </Stack>
        )}
      </Stack>
    </Container>
  );
}
