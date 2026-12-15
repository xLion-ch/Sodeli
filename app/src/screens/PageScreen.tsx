import {
  ActionIcon,
  Alert,
  Anchor,
  Box,
  Breadcrumbs,
  Button,
  Center,
  Group,
  Menu,
  Tooltip,
  Container,
  Stack,
  Text,
  Title,
  useMantineTheme,
} from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconFileTypePdf,
  IconFileText,
  IconFileZip,
  IconFolder,
  IconHistory,
  IconLink,
  IconTrash,
  IconListTree,
  IconListCheck,
  IconCheck,
  IconDots,
  IconListNumbers,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import { Link, useParams, useRouterState } from "@tanstack/react-router";
import { useContext, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { History } from "../components/History";
import { FileProblemAlert } from "../components/FileProblemAlert";
import { PdfExportDialog } from "../components/PdfExportDialog";
import { PageOutline } from "../components/PageOutline";
import { OUTLINE_ROOM, useOutline } from "../components/outline";
import { useSwipePage } from "../components/useEdgeSwipe";
import { FavoriteButton } from "../components/FavoriteButton";
import { HeaderSlot } from "../components/headerSlot";
import { noteOpened } from "../components/recentlyOpened";
import { phoneApp } from "../installed";
import { TitleIcon } from "../components/TitleIcon";
import { PageIcon } from "../components/PageIcon";
import { RestoreVersionButton } from "../components/RestoreVersionButton";
import { ShareLinks } from "../components/ShareLinks";
import { pageTitle } from "../components/pageTitle";
import { TitleInput } from "../components/TitleInput";
import { DatabaseView } from "../database/DatabaseView";
import { RowProperties } from "../database/RowProperties";
import { type EditorFocus, PageEditor } from "../editor/PageEditor";
import { useExport } from "../export/useExport";
import { router } from "../router";
import { desktop } from "../desktop";
import { t } from "../i18n";
import {
  getPage,
  isTrashed,
  linkingPages,
  listPages,
  type Page,
  restorePage,
  setNumberHeadings,
  subpagesOf,
} from "../store/pages";
import { useShortcut } from "../shortcuts/useShortcut";
import { hidesCompletedTasks, setHidesCompletedTasks } from "../store/completedTasks";
import { isFavorite, setFavorite } from "../store/favorites";
import { useCurrentSpace } from "../store/useCurrentSpace";
import { canEdit as roleCanEdit, useSpaceRole } from "../store/useSpaceRole";
import { useLocalQuery, useStore } from "../store/useStore";

/**
 * A page: its icon, its title, its blocks, its subpages, and the pages that link to it. Opening it makes its space the current
 * one, which new pages go into (useCurrentSpace). A page in the trash, and every page of a space the account only reads, is shown read-only.
 */
export function PageScreen() {
  const { space, page: id } = useParams({ from: "/logged-in/spaces/$space/pages/$page" });
  const { current, select } = useCurrentSpace();
  const [historyOpened, { open: openHistory, close: closeHistory }] = useDisclosure();
  const [linksOpened, { open: openLinks, close: closeLinks }] = useDisclosure();
  const exporter = useExport();
  const [pdfOpened, { open: openPdf, close: closePdf }] = useDisclosure();
  // The desktop menu's File › Export as PDF…, or Mod+P: the PDF's dialog, for this page.
  useEffect(() => desktop?.onExport((format) => format === "pdf" && openPdf()), [openPdf]);
  useShortcut("exportPdf", openPdf);
  useShortcut("history", openHistory);
  const theme = useMantineTheme();
  const wide = useMediaQuery(`(min-width: ${theme.breakpoints.md})`) ?? true;
  const outline = useOutline(wide);
  const store = useStore();
  const role = useSpaceRole(space);
  const canEdit = roleCanEdit(role);
  const state = useLocalQuery(
    async (store) => {
      const page = await getPage(store, space, id);
      const pages = page ? await listPages(store, space) : [];
      return {
        page,
        trashed: page ? isTrashed(pages, id) : false,
        subpages: pages.some((other) => other.parent === id && !other.deleted),
        // A row's database, whose properties it shows.
        database: pages.find((other) => other.id === page?.parent && other.kind === "database")?.id ?? null,
        ancestors: page ? ancestorsOf(pages, page) : [],
      };
    },
    [space, id],
  );

  // The pages last opened, which a phone's search offers in place of tabs (recentlyOpened.ts).
  useEffect(() => noteOpened(store.name, { space, page: id }), [store, space, id]);
  const headerSlot = useContext(HeaderSlot);
  const favorite = useLocalQuery((store) => isFavorite(store, space, id), [space, id]);
  // The account's choice for this page, the same on its devices (store/completedTasks.ts).
  const hideDone = useLocalQuery((store) => hidesCompletedTasks(store, space, id), [space, id]);
  const toggleDone = () => void setHidesCompletedTasks(store, space, id, !hideDone);

  // Opening a page makes its space the sidebar's, once: the sidebar may then switch to another while it stays open.
  const opened = useRef<string | null>(null);
  const editorFocus = useRef<EditorFocus | null>(null);
  useEffect(() => {
    if (!current || opened.current === `${space}/${id}`) return;
    opened.current = `${space}/${id}`;
    if (current.id !== space) select(space);
  }, [current, space, id, select]);

  // A page in the trash has no star (FavoriteButton).
  useShortcut(
    "toggleFavorite",
    () => void isFavorite(store, space, id).then((favorite) => setFavorite(store, space, id, !favorite)),
    state?.trashed === false,
  );

  // A page of blocks has an outline, and tasks to hide; a database doesn't.
  useShortcut("outline", outline.toggle, state?.page?.kind === "page");
  useShortcut("toggleCompletedTasks", toggleDone, state?.page?.kind === "page" && hideDone !== undefined);
  // In the installed web app, a swipe from the left edge goes back from a page below the first level, and one from the
  // right edge opens the outline, where it's a drawer (useEdgeSwipe).
  useSwipePage(
    state?.page?.parent === null,
    state?.page?.kind === "page" && !wide
      ? { opened: outline.drawer, open: outline.openDrawer, close: outline.closeDrawer }
      : null,
  );

  // Known before the page shows, so that a new page's title takes the focus.
  if (!state || role === undefined) return null;
  const editable = canEdit && !state.trashed;
  if (!state.page) {
    return (
      <Center h="50vh">
        <Stack align="center" gap="xs">
          <Title order={3}>{t("pages.missingTitle")}</Title>
          <Text c="dimmed">{t("pages.missing")}</Text>
        </Stack>
      </Center>
    );
  }

  const withOutline = state.page.kind === "page";
  return (
    <Box style={{ paddingRight: withOutline && wide && outline.pinned ? OUTLINE_ROOM : undefined }}>
      {phoneApp && headerSlot
        ? createPortal(
            <PhoneHeader
              space={space}
              page={state.page}
              trashed={state.trashed}
              subpages={state.subpages}
              editable={editable}
              favorite={favorite ?? false}
              outline={withOutline ? outline.toggle : null}
              hideDone={withOutline ? (hideDone ?? false) : null}
              onToggleDone={toggleDone}
              onLinks={openLinks}
              onHistory={openHistory}
              onPdf={openPdf}
            />,
            headerSlot,
          )
        : null}
      <Group justify="space-between" gap="sm" wrap="nowrap" mb="md" display={phoneApp ? "none" : undefined}>
        <PagePath space={space} ancestors={state.ancestors} page={state.page} />
        <Group gap={6} wrap="nowrap">
          <Menu position="bottom-end" withArrow>
            <Menu.Target>
              <Tooltip label={t("export.title")} withArrow>
                <ActionIcon variant="default" aria-label={t("export.title")}>
                  <IconDownload size={18} />
                </ActionIcon>
              </Tooltip>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>{t("export.markdown")}</Menu.Label>
              <Menu.Item leftSection={<IconFileText size={16} />} onClick={() => void exporter.page(space, id, false)}>
                {t("export.page")}
              </Menu.Item>
              {state.subpages && (
                <Menu.Item leftSection={<IconFolder size={16} />} onClick={() => void exporter.page(space, id, true)}>
                  {t("export.withSubpages")}
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Item leftSection={<IconFileZip size={16} />} onClick={() => void exporter.everything()}>
                {t("export.everything")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Label>{t("export.pdf")}</Menu.Label>
              <Menu.Item leftSection={<IconFileTypePdf size={16} />} onClick={openPdf} data-export-pdf>
                {t("pdf.menu")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          {!state.trashed && <FavoriteButton space={space} page={id} />}
          {!state.trashed && (
            <Tooltip label={t("links.title")} withArrow>
              <ActionIcon variant="default" aria-label={t("links.title")} onClick={openLinks}>
                <IconLink size={18} />
              </ActionIcon>
            </Tooltip>
          )}
          {withOutline && (
            <Tooltip label={hideDone ? t("pages.showCompleted") : t("pages.hideCompleted")} withArrow>
              <ActionIcon
                variant={hideDone ? "light" : "default"}
                aria-label={t("pages.hideCompleted")}
                aria-pressed={hideDone ?? false}
                disabled={hideDone === undefined}
                onClick={toggleDone}
                data-hide-completed
              >
                <IconListCheck size={18} />
              </ActionIcon>
            </Tooltip>
          )}
          {withOutline && (
            <Tooltip label={t("outline.title")} withArrow>
              <ActionIcon
                variant={wide && outline.pinned ? "light" : "default"}
                aria-label={t("outline.title")}
                aria-pressed={wide ? outline.pinned : outline.drawer}
                onClick={outline.toggle}
              >
                <IconListTree size={18} />
              </ActionIcon>
            </Tooltip>
          )}
          <Tooltip label={t("history.title")} withArrow>
            <ActionIcon variant="default" aria-label={t("history.title")} onClick={openHistory}>
              <IconHistory size={18} />
            </ActionIcon>
          </Tooltip>
          {withOutline && editable && (
            <Menu position="bottom-end" withArrow>
              <Menu.Target>
                <Tooltip label={t("pages.options")} withArrow>
                  <ActionIcon variant="default" aria-label={t("pages.options")}>
                    <IconDots size={18} />
                  </ActionIcon>
                </Tooltip>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={<IconListNumbers size={16} />}
                  rightSection={state.page.numberHeadings ? <IconCheck size={14} /> : null}
                  onClick={() => void setNumberHeadings(store, space, id, !state.page!.numberHeadings)}
                >
                  {t("pages.numberHeadings")}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>
      <PdfExportDialog opened={pdfOpened} onClose={closePdf} space={space} page={id} hasSubpages={state.subpages} />
      <ShareLinks space={space} page={id} editable={canEdit} opened={linksOpened} onClose={closeLinks} />
      <History
        space={space}
        page={id}
        opened={historyOpened}
        onClose={closeHistory}
        actions={
          // A page in the trash itself can come back with a version; one in it with a page above it can't.
          !canEdit || (state.trashed && !state.page.deleted)
            ? undefined
            : (_version, snapshot) => (
                <RestoreVersionButton
                  space={space}
                  page={id}
                  snapshot={snapshot}
                  inTrash={state.page!.deleted}
                  onDone={closeHistory}
                />
              )
        }
      />
      {withOutline && <PageOutline key={id} space={space} page={id} outline={outline} wide={wide} />}
      <Container size={state.page.kind === "database" ? "xl" : "md"} pb={withOutline ? 0 : "xl"}>
        <Stack>
          {state.trashed && <TrashedNotice page={state.page} editable={canEdit} />}
          {/* Keyed apart from TitleInput, its sibling: two children with one key make React lose track of them. */}
          <FileProblemAlert key={`file-problem:${state.page.id}`} />
          <Group gap="sm" wrap="nowrap" align="center">
            <TitleIcon page={state.page} editable={editable} />
            <TitleInput
              key={state.page.id}
              page={state.page}
              readOnly={!editable}
              onEnter={() => editorFocus.current?.()}
            />
          </Group>
          {state.database && <RowProperties space={space} database={state.database} row={id} editable={editable} />}
          {state.page.kind === "database" ? (
            <DatabaseView space={space} database={id} editable={editable} />
          ) : (
            <Box mx={{ base: -32, sm: -54 }} data-editor-frame>
              <PageEditor
                key={state.page.id}
                space={space}
                page={id}
                editable={editable}
                focus={editorFocus}
                numberHeadings={state.page.numberHeadings}
                hideDone={hideDone ?? false}
              />
            </Box>
          )}
          {state.page.kind === "page" && <Subpages space={space} page={id} />}
          <LinkedFrom space={space} page={id} />
        </Stack>
        {/* Below a page of blocks, room to scroll its end up to a quarter of the screen's height, with the shell's
            padding; a click there goes on writing on a line at the end. A database ends where its rows do. */}
        {withOutline && (
          <Box
            h="calc(75dvh - var(--app-shell-padding) - env(safe-area-inset-bottom, 0px))"
            style={{ cursor: editable ? "text" : undefined }}
            onClick={() => editorFocus.current?.("end")}
            data-page-end
          />
        )}
      </Container>
    </Box>
  );
}

/**
 * The installed web app's header on a phone, for a page: back, as the system's would, the page's title, and one menu
 * of what the page's buttons do elsewhere: its star, its links, its outline, its completed tasks, its history, its
 * exports and its options.
 */
function PhoneHeader({
  space,
  page,
  trashed,
  subpages,
  editable,
  favorite,
  outline,
  hideDone,
  onToggleDone,
  onLinks,
  onHistory,
  onPdf,
}: {
  space: string;
  page: Page;
  trashed: boolean;
  subpages: boolean;
  editable: boolean;
  favorite: boolean;
  /** Opens the outline, for a page of blocks. */
  outline: (() => void) | null;
  /** Whether the page hides its completed tasks, for a page of blocks. */
  hideDone: boolean | null;
  onToggleDone: () => void;
  onLinks: () => void;
  onHistory: () => void;
  onPdf: () => void;
}) {
  const store = useStore();
  const exporter = useExport();
  useRouterState({ select: (state) => state.location.href });
  return (
    <>
      {router.history.canGoBack() && (
        <ActionIcon variant="subtle" color="gray" aria-label={t("nav.back")} onClick={() => router.history.back()}>
          <IconChevronLeft size={22} />
        </ActionIcon>
      )}
      <Group gap={6} wrap="nowrap" style={{ flex: 1, minWidth: 0 }} aria-current="page" data-header-title>
        <PageIcon icon={page.icon} database={page.kind === "database"} />
        <Text fw={500} truncate>
          {pageTitle(page)}
        </Text>
      </Group>
      <Menu position="bottom-end">
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" aria-label={t("pages.actions", { title: pageTitle(page) })}>
            <IconDots size={20} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {!trashed && (
            <Menu.Item
              leftSection={
                favorite ? <IconStarFilled size={16} color="var(--mantine-color-yellow-5)" /> : <IconStar size={16} />
              }
              onClick={() => void setFavorite(store, space, page.id, !favorite)}
            >
              {favorite ? t("favorites.remove") : t("favorites.add")}
            </Menu.Item>
          )}
          {!trashed && (
            <Menu.Item leftSection={<IconLink size={16} />} onClick={onLinks}>
              {t("links.title")}
            </Menu.Item>
          )}
          {outline && (
            <Menu.Item leftSection={<IconListTree size={16} />} onClick={outline}>
              {t("outline.title")}
            </Menu.Item>
          )}
          {hideDone !== null && (
            <Menu.Item leftSection={<IconListCheck size={16} />} onClick={onToggleDone}>
              {hideDone ? t("pages.showCompleted") : t("pages.hideCompleted")}
            </Menu.Item>
          )}
          <Menu.Item leftSection={<IconHistory size={16} />} onClick={onHistory}>
            {t("history.title")}
          </Menu.Item>
          {outline && editable && (
            <Menu.Item
              leftSection={<IconListNumbers size={16} />}
              rightSection={page.numberHeadings ? <IconCheck size={14} /> : null}
              onClick={() => void setNumberHeadings(store, space, page.id, !page.numberHeadings)}
            >
              {t("pages.numberHeadings")}
            </Menu.Item>
          )}
          <Menu.Divider />
          <Menu.Label>{t("export.title")}</Menu.Label>
          <Menu.Item leftSection={<IconFileText size={16} />} onClick={() => void exporter.page(space, page.id, false)}>
            {t("export.page")}
          </Menu.Item>
          {subpages && (
            <Menu.Item leftSection={<IconFolder size={16} />} onClick={() => void exporter.page(space, page.id, true)}>
              {t("export.withSubpages")}
            </Menu.Item>
          )}
          <Menu.Item leftSection={<IconFileTypePdf size={16} />} onClick={onPdf}>
            {t("pdf.menu")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </>
  );
}

/** A page's ancestors, the outermost first, as far as they're known here. */
function ancestorsOf(pages: Page[], page: Page): Page[] {
  const byId = new Map(pages.map((other) => [other.id, other]));
  const ancestors: Page[] = [];
  for (let parent = page.parent; parent !== null && ancestors.length < 100;) {
    const found = byId.get(parent);
    if (!found) break;
    ancestors.unshift(found);
    parent = found.parent;
  }
  return ancestors;
}

/**
 * Back and forward, as the browser's, and the path to the page: its ancestors, each a link, and its own title. Top left,
 * level with the page's buttons on the right.
 */
function PagePath({ space, ancestors, page }: { space: string; ancestors: Page[]; page: Page }) {
  // Location changes re-render it, so that Back knows whether there's anything to go back to.
  useRouterState({ select: (state) => state.location.href });
  return (
    <Group gap={4} wrap="nowrap" miw={0} data-page-path>
      <Tooltip label={t("nav.back")} withArrow>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("nav.back")}
          disabled={!router.history.canGoBack()}
          onClick={() => router.history.back()}
        >
          <IconChevronLeft size={18} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t("nav.forward")} withArrow>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("nav.forward")}
          onClick={() => router.history.forward()}
        >
          <IconChevronRight size={18} />
        </ActionIcon>
      </Tooltip>
      <Breadcrumbs
        separator={<IconChevronRight size={12} style={{ opacity: 0.5 }} />}
        separatorMargin={4}
        ml={4}
        style={{ minWidth: 0, flexWrap: "nowrap", overflow: "hidden" }}
        aria-label={t("nav.path")}
      >
        {ancestors.map((ancestor) => (
          <Anchor
            key={ancestor.id}
            size="sm"
            c="dimmed"
            underline="hover"
            truncate
            maw={160}
            renderRoot={(props) => (
              <Link to="/spaces/$space/pages/$page" params={{ space, page: ancestor.id }} {...props} />
            )}
          >
            <Group gap={4} wrap="nowrap">
              <PageIcon icon={ancestor.icon} database={ancestor.kind === "database"} />
              <Text size="sm" truncate inherit>
                {pageTitle(ancestor)}
              </Text>
            </Group>
          </Anchor>
        ))}
        <Group gap={4} wrap="nowrap" maw={220} style={{ minWidth: 0 }} aria-current="page">
          <PageIcon icon={page.icon} database={page.kind === "database"} />
          <Text size="sm" truncate>
            {pageTitle(page)}
          </Text>
        </Group>
      </Breadcrumbs>
    </Group>
  );
}

/** The page's subpages, under it, if there are any. A database's are its rows, which its views show. */
function Subpages({ space, page }: { space: string; page: string }) {
  const pages = useLocalQuery((store) => subpagesOf(store, space, page), [space, page]);
  return <PageLinks label={t("pages.subpages")} pages={pages} data-subpages />;
}

/** The pages that link to this one, under it, if there are any. */
function LinkedFrom({ space, page }: { space: string; page: string }) {
  const pages = useLocalQuery((store) => linkingPages(store, space, page), [space, page]);
  return <PageLinks label={t("pages.linkedFrom")} pages={pages} data-linked-from />;
}

/** Links to pages under a label, or nothing without any. */
function PageLinks({
  label,
  pages,
  ...marks
}: {
  label: string;
  pages: Page[] | undefined;
  "data-subpages"?: boolean;
  "data-linked-from"?: boolean;
}) {
  if (!pages || pages.length === 0) return null;
  return (
    <Stack gap={4} mt="xl" {...marks}>
      <Text size="xs" fw={600} c="dimmed">
        {label}
      </Text>
      {pages.map((page) => (
        <Anchor
          key={page.id}
          renderRoot={(props) => (
            <Link to="/spaces/$space/pages/$page" params={{ space: page.space, page: page.id }} {...props} />
          )}
          size="sm"
        >
          <Group gap={6} wrap="nowrap">
            <PageIcon icon={page.icon} database={page.kind === "database"} />
            {pageTitle(page)}
          </Group>
        </Anchor>
      ))}
    </Stack>
  );
}

function TrashedNotice({ page, editable }: { page: Page; editable: boolean }) {
  const store = useStore();
  return (
    <Alert color="orange" icon={<IconTrash />} title={t("pages.inTrash")}>
      <Stack gap="xs" align="flex-start">
        <Text size="sm">{page.deleted ? t("pages.inTrashText") : t("pages.parentInTrashText")}</Text>
        {page.deleted && editable && (
          <Button size="xs" variant="light" color="orange" onClick={() => void restorePage(store, page.space, page.id)}>
            {t("trash.restore")}
          </Button>
        )}
      </Stack>
    </Alert>
  );
}
