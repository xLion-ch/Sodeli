/**
 * The header's tabs, browser-like: each shows a path of the app, the active one the path shown. Navigating changes the
 * active tab's path; a link opened in a tab of its own adds one after it. Pure, so that it's unit tested; TabBar keeps
 * it per account on the device.
 */
export interface Tab {
  id: string;
  path: string;
}

export interface Tabs {
  tabs: Tab[];
  active: string;
}

/** At most this many tabs: the oldest beyond them closes. */
export const TABS_MAX = 20;

export function newTabs(path: string, id: string): Tabs {
  return { tabs: [{ id, path }], active: id };
}

/** The active tab now shows `path`. */
export function follow(state: Tabs, path: string): Tabs {
  const active = state.tabs.find((tab) => tab.id === state.active);
  if (!active || active.path === path) return state;
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === state.active ? { ...tab, path } : tab)) };
}

/** A new tab for `path`, right of the active one, and active. */
export function openTab(state: Tabs, path: string, id: string): Tabs {
  const index = state.tabs.findIndex((tab) => tab.id === state.active);
  const tabs = [...state.tabs];
  tabs.splice(index + 1, 0, { id, path });
  while (tabs.length > TABS_MAX) tabs.splice(tabs[0]!.id === id ? 1 : 0, 1);
  return { tabs, active: id };
}

export function activate(state: Tabs, id: string): Tabs {
  return state.tabs.some((tab) => tab.id === id) ? { ...state, active: id } : state;
}

/** Without the tab; closing the active one makes the one right of it active, or else the one left. The last stays. */
export function closeTab(state: Tabs, id: string): Tabs {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0 || state.tabs.length === 1) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  const active = state.active === id ? tabs[Math.min(index, tabs.length - 1)]!.id : state.active;
  return { tabs, active };
}

/** Moves a tab to `index`, where it lands among the others (0 the first); the active one stays active. */
export function moveTab(state: Tabs, id: string, index: number): Tabs {
  const tab = state.tabs.find((candidate) => candidate.id === id);
  if (!tab) return state;
  const others = state.tabs.filter((candidate) => candidate.id !== id);
  const at = Math.max(0, Math.min(index, others.length));
  return { ...state, tabs: [...others.slice(0, at), tab, ...others.slice(at)] };
}

/** The tab `delta` places right of the active one (left if negative), round from the end to the start. */
export function cycle(state: Tabs, delta: number): Tabs {
  const index = state.tabs.findIndex((tab) => tab.id === state.active);
  const count = state.tabs.length;
  return { ...state, active: state.tabs[(((index + delta) % count) + count) % count]!.id };
}

/** The `n`th tab, 1 to 8, active; 9 is the last, as in browsers. Unchanged where there's no such tab. */
export function nth(state: Tabs, n: number): Tabs {
  const tab = n === 9 ? state.tabs.at(-1) : state.tabs[n - 1];
  return tab ? activate(state, tab.id) : state;
}

/** A closed tab back, where it was (or at the end, if fewer are left), and active. */
export function reopen(state: Tabs, tab: Tab, index: number): Tabs {
  const tabs = [...state.tabs];
  tabs.splice(Math.min(index, tabs.length), 0, tab);
  while (tabs.length > TABS_MAX) tabs.splice(tabs[0]!.id === tab.id ? 1 : 0, 1);
  return { tabs, active: tab.id };
}

export function activeTab(state: Tabs): Tab {
  return state.tabs.find((tab) => tab.id === state.active) ?? state.tabs[0]!;
}

/** A path in the app, on its own origin: not "//host/…". */
export function isAppPath(path: string): boolean {
  return path.startsWith("/") && !path.startsWith("//");
}

/** Tabs as kept, checked, or null when they aren't any. */
export function parseTabs(json: string | null): Tabs | null {
  if (json === null) return null;
  try {
    const value: unknown = JSON.parse(json);
    if (typeof value !== "object" || value === null) return null;
    const { tabs, active } = value as { tabs?: unknown; active?: unknown };
    if (!Array.isArray(tabs) || typeof active !== "string") return null;
    const valid = tabs.filter(
      (tab): tab is Tab =>
        typeof tab === "object" &&
        tab !== null &&
        typeof (tab as Tab).id === "string" &&
        typeof (tab as Tab).path === "string" &&
        isAppPath((tab as Tab).path),
    );
    if (valid.length === 0) return null;
    return {
      tabs: valid.slice(-TABS_MAX).map(({ id, path }) => ({ id, path })),
      active: valid.some((tab) => tab.id === active) ? active : valid[0]!.id,
    };
  } catch {
    return null;
  }
}
