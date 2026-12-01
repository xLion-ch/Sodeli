import {
  Alert,
  AppShell,
  Badge,
  Box,
  Burger,
  Center,
  Container,
  Group,
  Loader,
  NavLink,
  ScrollArea,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconLinkOff, IconNotebook, IconWifiOff } from "@tabler/icons-react";
import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { api, ApiError, type Shared } from "../api/client";
import { TitleIcon } from "../components/TitleIcon";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { DatabaseView } from "../database/DatabaseView";
import { RowProperties } from "../database/RowProperties";
import { TitleInput } from "../components/TitleInput";
import { PageEditor } from "../editor/PageEditor";
import { t } from "../i18n";
import { deleteDatabase } from "../store/db";
import { linkServer } from "../store/linkServer";
import { listPages, type PageNode, pageTree, withoutRows } from "../store/pages";
import { LocalStore } from "../store/store";
import { Syncer } from "../store/syncer";
import { useLocalQuery } from "../store/useStore";
import { StoreContext } from "../store/useStore";
import { type Viewing, ViewingContext } from "../store/viewing";
import { shellSafeArea } from "../safeArea";

type State =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "offline" }
  | { kind: "open"; store: LocalStore; syncer: Syncer; shared: Shared };

/**
 * A link's pages, for anyone who has it, without a login: the page and its subpages as the server has them now. They
 * go into a local store of their own, for as long as the link is open, so that the same components show them as show
 * the account's pages. A read-only link's are only shown; an editable one's are edited as the account's are, and
 * synced through the link (linkServer), its edits pushed before the store goes as the link closes.
 */
export function SharedScreen() {
  const { token } = useParams({ from: "/shared/$token" });
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    // Of the token, enough to tell links apart, not to use one.
    const name = `sodeli-shared-${token.slice(0, 8)}`;
    let store: LocalStore | null = null;
    let syncer: Syncer | null = null;
    let editing = false;
    void (async () => {
      let shared: Shared;
      try {
        shared = await api.shared(token, controller.signal);
      } catch (error) {
        if (!controller.signal.aborted) setState({ kind: error instanceof ApiError ? "missing" : "offline" });
        return;
      }
      await deleteDatabase(name).catch(() => {});
      if (controller.signal.aborted) return;
      store = await LocalStore.openNamed(name);
      await store.applyRecords(shared.space, shared.records);
      if (controller.signal.aborted) return;
      syncer = new Syncer(store, linkServer(token, shared.space, shared.editable));
      // A read-only link's pages are as they were fetched: only an editable one's sync.
      editing = shared.editable;
      if (editing) syncer.start();
      setState({ kind: "open", store, syncer, shared });
    })();
    // Edits not on the server yet would go with the tab: the browser asks first.
    const leaving = (event: BeforeUnloadEvent) => {
      const status = syncer?.status();
      if (editing && status && (status.pending > 0 || status.kind === "syncing")) event.preventDefault();
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      controller.abort();
      if (store) {
        const closing = store;
        syncer?.stop();
        // What was edited last goes to the server first, if it can.
        const flushed = editing && syncer ? syncer.sync("push").catch(() => {}) : Promise.resolve();
        void flushed.finally(() => {
          closing.close();
          void deleteDatabase(name).catch(() => {});
        });
      }
    };
  }, [token]);

  const viewing = useMemo<Viewing>(
    () => ({
      pageRoute: (_space, page) => ({ to: "/shared/$token/$page", params: { token, page } }),
      files: { downloadFile: (_space, id) => api.sharedFile(token, id) },
    }),
    [token],
  );

  switch (state.kind) {
    case "loading":
      return (
        <Center h="100dvh">
          <Loader />
        </Center>
      );
    case "missing":
    case "offline":
      return (
        <Center h="100dvh" p="md">
          <Alert
            color={state.kind === "missing" ? "gray" : "red"}
            icon={state.kind === "missing" ? <IconLinkOff /> : <IconWifiOff />}
            title={state.kind === "missing" ? t("shared.missingTitle") : t("server.unreachable")}
            maw={480}
          >
            {state.kind === "missing" ? t("shared.missing") : t("form.offline")}
          </Alert>
        </Center>
      );
    case "open":
      return (
        <StoreContext value={state}>
          <ViewingContext value={viewing}>
            <SharedShell token={token} shared={state.shared} />
          </ViewingContext>
        </StoreContext>
      );
  }
}

function SharedShell({ token, shared }: { token: string; shared: Shared }) {
  const [opened, { toggle }] = useDisclosure();
  const { page } = useParams({ strict: false });
  const current = page ?? shared.page;
  const pages = useLocalQuery((store) => listPages(store, shared.space), [shared.space]);

  return (
    <AppShell
      header={shellSafeArea.header}
      navbar={{ width: 280, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding="md"
    >
      <AppShell.Header style={shellSafeArea.headerStyle}>
        <Group h="100%" px="md" gap="sm">
          <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label={t("shell.toggleSidebar")} />
          <ThemeIcon size={28} radius="xl" variant="light">
            <IconNotebook size={18} stroke={1.5} />
          </ThemeIcon>
          <Title order={4}>Sodeli</Title>
          <Badge variant="light" color={shared.editable ? undefined : "gray"} data-link-mode>
            {shared.editable ? t("shared.canEdit") : t("spaces.readOnly")}
          </Badge>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar style={shellSafeArea.navbarStyle}>
        <AppShell.Section grow component={ScrollArea}>
          {pages && (
            <Box role="tree" aria-label={t("shell.pages")}>
              {withoutRows(pageTree(pages)).map((node) => (
                <SharedTreeRow key={node.id} token={token} node={node} current={current} />
              ))}
            </Box>
          )}
        </AppShell.Section>
      </AppShell.Navbar>
      <AppShell.Main style={shellSafeArea.mainStyle}>
        <SharedPage key={current} space={shared.space} id={current} editable={shared.editable} />
      </AppShell.Main>
    </AppShell>
  );
}

function SharedTreeRow({ token, node, current }: { token: string; node: PageNode; current: string }) {
  return (
    <NavLink
      renderRoot={(props) => <Link to="/shared/$token/$page" params={{ token, page: node.id }} {...props} />}
      label={pageTitle(node)}
      leftSection={<PageIcon icon={node.icon} database={node.kind === "database"} />}
      active={node.id === current}
      defaultOpened
      py={4}
      style={{ borderRadius: "var(--mantine-radius-sm)" }}
    >
      {node.children.length > 0
        ? node.children.map((child) => <SharedTreeRow key={child.id} token={token} node={child} current={current} />)
        : undefined}
    </NavLink>
  );
}

/** One of the link's pages, as PageScreen shows a page, edited where the link is editable. */
function SharedPage({ space, id, editable }: { space: string; id: string; editable: boolean }) {
  const state = useLocalQuery(
    async (store) => {
      const pages = await listPages(store, space);
      const page = pages.find((candidate) => candidate.id === id);
      const database = pages.find((other) => other.id === page?.parent && other.kind === "database")?.id ?? null;
      return { page, database };
    },
    [space, id],
  );

  if (!state) return null;
  if (!state.page) {
    return (
      <Center h="50vh">
        <Text c="dimmed">{t("shared.pageMissing")}</Text>
      </Center>
    );
  }

  return (
    <Box>
      <Container size={state.page.kind === "database" ? "xl" : "md"} pb="xl">
        <Stack>
          <Group gap="sm" wrap="nowrap" align="center">
            <TitleIcon page={state.page} editable={editable} />
            {editable ? (
              <TitleInput page={state.page} readOnly={false} onEnter={() => {}} />
            ) : (
              <Title order={1} c={state.page.title.trim() === "" ? "dimmed" : undefined}>
                {pageTitle(state.page)}
              </Title>
            )}
          </Group>
          {state.database && <RowProperties space={space} database={state.database} row={id} editable={editable} />}
          {state.page.kind === "database" ? (
            <DatabaseView space={space} database={id} editable={editable} />
          ) : (
            <Box mx={{ base: -32, sm: -54 }} data-editor-frame>
              <PageEditor space={space} page={id} editable={editable} />
            </Box>
          )}
        </Stack>
      </Container>
    </Box>
  );
}
