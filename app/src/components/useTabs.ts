import { useRouterState } from "@tanstack/react-router";
import { createContext, useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { router } from "../router";
import { newId } from "../store/ids";
import { forgetTab, leaveTab, showTab } from "./tabScroll";
import { useStore } from "../store/useStore";
import {
  activate,
  activeTab,
  closeTab,
  cycle,
  follow,
  isAppPath,
  moveTab,
  newTabs,
  nth,
  openTab,
  parseTabs,
  reopen,
  type Tab,
  type Tabs,
  TABS_MAX,
} from "./tabs";

/** Opens a path of the app in a tab of its own, where the header has tabs (Shell); null elsewhere. */
export const OpenInTab = createContext<((path: string) => void) | null>(null);

/**
 * The header's tabs (tabs.ts), kept per account on this device (localStorage, a convenience only). The active one
 * follows navigation; a link opened with Cmd/Ctrl or the middle button opens in a tab of its own; the middle button
 * on a tab closes it. Closed tabs come back, the last first, while the page stays open. A tab shown again is scrolled
 * where it was left.
 */
export function useTabs(): {
  state: Tabs;
  open: (path: string) => void;
  show: (id: string) => void;
  close: (id: string) => void;
  /** The tab `delta` places right of the active one, or left. */
  step: (delta: number) => void;
  /** The nth tab, 1 to 8, or the last for 9. */
  showNth: (n: number) => void;
  /** The tab closed last, back where it was: false when none is left. */
  reopenLast: () => boolean;
  /** A tab dragged to `index` among the others. */
  move: (id: string, index: number) => void;
} {
  const store = useStore();
  const tabs = useMemo(() => tabStore(`sodeli.tabs.${store.name}`), [store.name]);
  const state = useSyncExternalStore(tabs.subscribe, tabs.get);
  const href = useRouterState({ select: (router) => router.location.href });

  useEffect(() => tabs.set(follow(tabs.get(), href)), [tabs, href]);

  // Another tab shown: the one left keeps where it was scrolled to, and the one shown goes back to its (tabScroll.ts).
  const go = useCallback(
    (next: Tabs) => {
      const left = tabs.get().active;
      if (next.active !== left) leaveTab(left);
      tabs.set(next);
      const path = activeTab(next).path;
      if (path !== router.state.location.href) router.history.push(path);
      if (next.active !== left) showTab(next.active);
    },
    [tabs],
  );
  const open = useCallback((path: string) => go(openTab(tabs.get(), path, newId())), [go, tabs]);
  const show = useCallback((id: string) => go(activate(tabs.get(), id)), [go, tabs]);
  const close = useCallback(
    (id: string) => {
      const state = tabs.get();
      const next = closeTab(state, id);
      const index = state.tabs.findIndex((tab) => tab.id === id);
      if (next !== state) tabs.closed.push({ tab: state.tabs[index]!, index });
      go(next);
      forgetTab(id);
    },
    [go, tabs],
  );
  const move = useCallback((id: string, index: number) => tabs.set(moveTab(tabs.get(), id, index)), [tabs]);
  const step = useCallback((delta: number) => go(cycle(tabs.get(), delta)), [go, tabs]);
  const showNth = useCallback((n: number) => go(nth(tabs.get(), n)), [go, tabs]);
  const reopenLast = useCallback(() => {
    const last = tabs.closed.pop();
    if (!last) return false;
    go(reopen(tabs.get(), last.tab, last.index));
    return true;
  }, [go, tabs]);

  // Links of the app opened with Cmd/Ctrl or the middle button: in a tab of their own, not the browser's.
  useEffect(() => {
    const intercept = (event: MouseEvent) => {
      const middle = event.type === "auxclick" && event.button === 1;
      if (!middle && !(event.type === "click" && (event.metaKey || event.ctrlKey))) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || link.origin !== location.origin) {
        return;
      }
      const href = link.getAttribute("href") ?? "";
      if (!isAppPath(href) || href.startsWith("/api/")) return;
      event.preventDefault();
      event.stopPropagation();
      open(link.pathname + link.search);
    };
    document.addEventListener("click", intercept, true);
    document.addEventListener("auxclick", intercept, true);
    return () => {
      document.removeEventListener("click", intercept, true);
      document.removeEventListener("auxclick", intercept, true);
    };
  }, [open]);

  return { state, open, show, close, step, showNth, reopenLast, move };
}

/** Tabs in localStorage, by key, shared by every component that shows them. */
const stores = new Map<string, ReturnType<typeof makeTabStore>>();

function tabStore(key: string) {
  let store = stores.get(key);
  if (!store) {
    store = makeTabStore(key);
    stores.set(key, store);
  }
  return store;
}

function makeTabStore(key: string) {
  const listeners = new Set<() => void>();
  let state: Tabs | null = null;
  /** Tabs closed, and where they were, the last at the end: kept while the page is open, at most TABS_MAX. */
  const closed: { tab: Tab; index: number }[] = [];
  const get = (): Tabs => {
    if (state === null) {
      let kept: string | null = null;
      try {
        kept = localStorage.getItem(key);
      } catch {
        // Blocked storage: the tabs last as long as the page.
      }
      state = parseTabs(kept) ?? newTabs(router.state.location.href, newId());
    }
    return state;
  };
  return {
    get,
    closed: {
      push(entry: { tab: Tab; index: number }) {
        closed.push(entry);
        if (closed.length > TABS_MAX) closed.shift();
      },
      pop: () => closed.pop(),
    },
    set(next: Tabs) {
      if (next === state) return;
      state = next;
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // As above.
      }
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
