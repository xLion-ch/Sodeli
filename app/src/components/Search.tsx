import { Badge, Group, Highlight, Kbd, Modal, NavLink, Stack, Text, UnstyledButton } from "@mantine/core";
import { useDebouncedValue, useDisclosure } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { phone, phoneApp } from "../installed";
import { isTrashed, listPages } from "../store/pages";
import { recentlyOpened } from "./recentlyOpened";
import { searchOpeners } from "./searchOpener";
import { format } from "../shortcuts/keys";
import { apple, useShortcut } from "../shortcuts/useShortcut";
import { searchPages, type SearchResult } from "../store/search";
import { listSpaces } from "../store/spaces";
import { useLocalQuery, useStore } from "../store/useStore";
import { PageIcon } from "./PageIcon";
import { pageTitle } from "./pageTitle";
import { spaceLabel } from "./spaceName";
import { SearchInput } from "./SearchInput";

/**
 * Search, in the sidebar and with Mod+K (Cmd+K on Apple's systems, Ctrl+K elsewhere): the pages of every space on
 * this device whose title or text has every word typed, found in the local store, so it works offline. Arrows choose a
 * result, Enter opens it. Home has the same search on the page itself (SearchPanel, `inline`), where Mod+K goes to its
 * field instead. Without `withLink`, as on a phone's installed web app, whose bar at the foot opens it (BottomNav), only
 * the dialog.
 */
export function Search({ withLink = true }: { withLink?: boolean }) {
  const [opened, { open, close }] = useDisclosure();
  useShortcut("search", open);
  useEffect(() => {
    searchOpeners.add(open);
    return () => void searchOpeners.delete(open);
  }, [open]);

  return (
    <>
      {withLink && (
        <NavLink
          component="button"
          label={t("search.title")}
          leftSection={<IconSearch size={16} stroke={1.5} />}
          rightSection={
            <Kbd size="xs" visibleFrom="sm">
              {format("Mod+K", apple)}
            </Kbd>
          }
          onClick={open}
          py={6}
          style={{ borderRadius: "var(--mantine-radius-sm)" }}
        />
      )}
      {/* On a phone, full screen, with a heading whose arrow closes it (theme.ts). */}
      <Modal
        opened={opened}
        onClose={close}
        withCloseButton={phone}
        title={phone ? t("search.title") : undefined}
        size="lg"
        padding={0}
        yOffset="10vh"
      >
        {opened && <SearchPanel onDone={close} />}
      </Modal>
    </>
  );
}

/** The search's field and its results: in the dialog, or `inline` in a page, as Home has it. */
export function SearchPanel({ onDone, inline = false }: { onDone?: () => void; inline?: boolean }) {
  const store = useStore();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [debounced] = useDebouncedValue(query, 150);
  const [results, setResults] = useState<{ query: string; found: SearchResult[] }>({ query: "", found: [] });
  const [selected, setSelected] = useState(0);
  const spaces = useLocalQuery(listSpaces, []);
  const input = useRef<HTMLInputElement>(null);
  // On Home, Mod+K comes here rather than to the dialog, the same search: the page's shortcut wins over the shell's.
  useShortcut(
    "search",
    () => {
      input.current?.focus();
      input.current?.select();
    },
    inline,
  );

  useEffect(() => {
    if (!spaces) return;
    let current = true;
    void searchPages(
      store,
      spaces.map((space) => space.id),
      debounced,
    ).then((found) => {
      if (!current) return;
      setResults({ query: debounced, found });
      setSelected(0);
    });
    return () => {
      current = false;
    };
  }, [store, spaces, debounced]);

  const openResult = (result: SearchResult) => {
    onDone?.();
    void navigate({ to: "/spaces/$space/pages/$page", params: { space: result.page.space, page: result.page.id } });
  };
  // Enter right after typing: the results may still be the last query's, so it searches for what's typed first.
  const openSelected = async () => {
    if (results.query === query) {
      if (results.found[selected]) openResult(results.found[selected]);
      return;
    }
    const [first] = await searchPages(
      store,
      (spaces ?? []).map((space) => space.id),
      query,
    );
    if (first) openResult(first);
  };
  const words = results.query.split(/\s+/).filter(Boolean);
  // The installed web app on a phone has no tabs: the pages last opened stand in for them before anything's typed.
  const recent = useLocalQuery(
    async (store) =>
      phoneApp && !inline
        ? (
            await Promise.all(
              recentlyOpened(store.name).map(async ({ space, page }) => {
                const pages = await listPages(store, space);
                const found = pages.find((candidate) => candidate.id === page);
                return found && !isTrashed(pages, page) ? found : null;
              }),
            )
          ).filter((page) => page !== null)
        : [],
    [inline],
  );
  const names = new Map(spaces?.map((space) => [space.id, spaceLabel(space)]));

  return (
    <Stack gap={0}>
      <SearchInput
        ref={input}
        size="md"
        variant={inline ? "default" : "unstyled"}
        px={inline ? 0 : "md"}
        py={inline ? 0 : 4}
        autoFocus={!inline}
        aria-label={t("search.title")}
        placeholder={t("search.placeholder")}
        value={query}
        onClear={() => setQuery("")}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setSelected((index) => Math.min(index + 1, results.found.length - 1));
          else if (event.key === "ArrowUp") setSelected((index) => Math.max(index - 1, 0));
          else if (event.key === "Enter") void openSelected();
          else return;
          event.preventDefault();
        }}
        style={inline ? undefined : { borderBottom: "1px solid var(--mantine-color-default-border)" }}
      />
      {words.length === 0 && query === "" && recent && recent.length > 0 && (
        <Stack gap={2} p="xs" role="listbox" aria-label={t("search.recent")} data-recent>
          <Text size="xs" fw={600} c="dimmed" px="xs" pt={4}>
            {t("search.recent")}
          </Text>
          {recent.map((page) => (
            <UnstyledButton
              key={`${page.space}/${page.id}`}
              role="option"
              aria-selected={false}
              onClick={() => openResult({ page, snippet: null })}
              p="xs"
              style={{ borderRadius: "var(--mantine-radius-sm)" }}
            >
              <Group gap="xs" wrap="nowrap">
                <PageIcon icon={page.icon} database={page.kind === "database"} />
                <Text size="sm" fw={500} truncate style={{ flex: 1 }}>
                  {pageTitle(page)}
                </Text>
                {(spaces?.length ?? 0) > 1 && (
                  <Badge size="xs" variant="light" color="gray">
                    {names.get(page.space)}
                  </Badge>
                )}
              </Group>
            </UnstyledButton>
          ))}
        </Stack>
      )}
      {words.length > 0 && (
        <Stack
          gap={2}
          p="xs"
          mah={inline ? undefined : "60vh"}
          style={{ overflowY: "auto" }}
          role="listbox"
          aria-label={t("search.results")}
        >
          {results.found.length === 0 && (
            <Text size="sm" c="dimmed" p="sm">
              {t("search.none")}
            </Text>
          )}
          {results.found.map((result, index) => (
            <UnstyledButton
              key={`${result.page.space}/${result.page.id}`}
              role="option"
              aria-selected={index === selected}
              onClick={() => openResult(result)}
              onMouseMove={() => setSelected(index)}
              p="xs"
              style={{
                borderRadius: "var(--mantine-radius-sm)",
                background: index === selected ? "var(--mantine-color-default-hover)" : undefined,
              }}
            >
              <Group gap="xs" wrap="nowrap">
                <PageIcon icon={result.page.icon} database={result.page.kind === "database"} />
                <Highlight highlight={words} size="sm" fw={500} truncate style={{ flex: 1 }}>
                  {pageTitle(result.page)}
                </Highlight>
                {(spaces?.length ?? 0) > 1 && (
                  <Badge size="xs" variant="light" color="gray">
                    {names.get(result.page.space)}
                  </Badge>
                )}
              </Group>
              {result.snippet && (
                <Highlight highlight={words} size="xs" c="dimmed" lineClamp={2} pl={24}>
                  {result.snippet}
                </Highlight>
              )}
            </UnstyledButton>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
