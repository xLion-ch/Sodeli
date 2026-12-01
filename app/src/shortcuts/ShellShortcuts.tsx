import { useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useEffect } from "react";
import type { useTabs } from "../components/useTabs";
import { desktop } from "../desktop";
import { router } from "../router";
import { addRow } from "../store/databases";
import { createPage, isTrashed, listPages } from "../store/pages";
import { useCurrentSpace } from "../store/useCurrentSpace";
import { canEdit, useCanEdit, useSpaceRole } from "../store/useSpaceRole";
import { useStore } from "../store/useStore";
import { digit } from "./keys";
import { useShortcut } from "./useShortcut";

/**
 * The shortcuts of the app around the pages (shortcuts.ts): new pages, the tabs, going back and forward, the
 * sidebar, light and dark. Escape in a page's text leaves it for the page's row in the sidebar.
 */
export function ShellShortcuts({
  tabs,
  toggleSidebar,
  showSidebar,
}: {
  tabs: ReturnType<typeof useTabs>;
  toggleSidebar: () => void;
  showSidebar: () => void;
}) {
  const store = useStore();
  const navigate = useNavigate();
  const { current } = useCurrentSpace();
  const canAdd = useCanEdit(current?.id ?? "");
  const params: { space?: string; page?: string } = useParams({ strict: false });
  const openRole = useSpaceRole(params.space ?? "");
  // PageTree's, so that a new subpage shows under its page.
  const [, setExpanded] = useLocalStorage<string[]>({ key: `sodeli.expanded.${store.name}`, defaultValue: [] });
  const { setColorScheme, clearColorScheme } = useMantineColorScheme();
  const colorScheme = useComputedColorScheme("light");

  const show = (space: string, page: string) =>
    void navigate({ to: "/spaces/$space/pages/$page", params: { space, page } });

  useShortcut("newPage", () => {
    if (!current || !canAdd) return;
    void createPage(store, current.id, null).then((id) => show(current.id, id));
  });

  useShortcut("newSubpage", () => {
    const { space, page } = params;
    if (!space || !page || !canEdit(openRole)) return;
    void (async () => {
      const pages = await listPages(store, space);
      const parent = pages.find((other) => other.id === page);
      if (!parent || isTrashed(pages, page)) return;
      // A database's subpages are its rows.
      if (parent.kind === "database") return show(space, await addRow(store, space, page));
      const id = await createPage(store, space, page);
      setExpanded((list) => (list.includes(page) ? list : [...list, page]));
      show(space, id);
    })();
  });

  useShortcut("back", () => router.history.back());
  useShortcut("forward", () => router.history.forward());
  useShortcut("toggleSidebar", toggleSidebar);

  // Light or dark against the system's: back to following the system when it's the system's again.
  useShortcut("toggleColorScheme", () => {
    const next = colorScheme === "dark" ? "light" : "dark";
    const system = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    if (next === system) clearColorScheme();
    else setColorScheme(next);
  });

  useShortcut("newTab", () => tabs.open("/"));
  useShortcut("closeTab", () => {
    // The last tab closes the window in the desktop app, as in a browser; a browser's page can't close its own.
    if (tabs.state.tabs.length === 1) {
      if (desktop) window.close();
      return;
    }
    tabs.close(tabs.state.active);
  });
  useShortcut("reopenTab", () => void tabs.reopenLast());
  useShortcut("nextTab", () => tabs.step(1));
  useShortcut("previousTab", () => tabs.step(-1));
  useShortcut("goToTab", (event) => {
    const n = event ? digit(event) : null;
    if (n !== null) tabs.showNth(n);
  });

  // Escape in a page's text or title, where nothing else took it (a menu, a dialog): to the page's row in the sidebar.
  // BlockNote takes every Escape in its text: it closes a menu of its own, or else it leaves the editor (its
  // OverrideEscape), and its floating menus stop the event on the way. So this looks once the event is through: the
  // editor left for nothing (the body), or the title kept the focus and nothing took the key.
  useEffect(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const editor = target?.isContentEditable ? target.closest(".bn-editor") : null;
      if (!editor && !target?.matches("[data-page-title]")) return;
      setTimeout(() => {
        const active = document.activeElement;
        if (editor ? active !== document.body : event.defaultPrevented || active !== target) return;
        toSidebar();
      });
    };
    const toSidebar = () => {
      showSidebar();
      // Once the sidebar shows, on a phone.
      requestAnimationFrame(() => {
        const page = /\/pages\/([^/?#]+)/.exec(router.state.location.pathname)?.[1];
        const row =
          (page && document.querySelector<HTMLElement>(`[data-page="${CSS.escape(decodeURIComponent(page))}"] a`)) ||
          document.querySelector<HTMLElement>("[data-page] a");
        row?.focus();
      });
    };
    window.addEventListener("keydown", leave, true);
    return () => window.removeEventListener("keydown", leave, true);
  }, [showSidebar]);

  return null;
}
