import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  isRedirect,
  Outlet,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";
import { api, ApiError } from "./api/client";
import { getSession } from "./auth/session";
import { desktop, needsServer } from "./desktop";
import { installedIos } from "./installed";
import { DesktopLogin } from "./screens/DesktopLogin";
import { ForgotPassword } from "./screens/ForgotPassword";
import { NewPageScreen, ShareScreen } from "./screens/Capture";
import { Home } from "./screens/Home";
import { ImageScreen } from "./screens/ImageScreen";
import { Join } from "./screens/Join";
import { LoggedIn } from "./screens/LoggedIn";
import { Login } from "./screens/Login";
import { NotFound } from "./screens/NotFound";
import { PageScreen } from "./screens/PageScreen";
import { ResetPassword } from "./screens/ResetPassword";
import { Server } from "./screens/Server";
import { Settings } from "./screens/settings/Settings";
import { Setup } from "./screens/Setup";
import { SharedScreen } from "./screens/SharedScreen";
import { TasksScreen } from "./screens/TasksScreen";

/**
 * The app's paths. The server answers every path outside /api with the app (UiAction), and the desktop app every
 * path of sodeli://app/ (protocol.ts), so the router owns them all. Routes are made in code, not from files, and
 * none is loaded lazily: the build is one index.html.
 */
const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: NotFound,
});

/** Every screen that needs a login. Without one: the setup on a fresh server, else the login. */
const loggedInRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "logged-in",
  beforeLoad: async () => {
    if (getSession()) return;
    if (await needsServer()) throw redirect({ to: "/server" });
    const status = await api.setupStatus().catch(() => null);
    throw redirect({ to: status?.needed ? "/setup" : "/login" });
  },
  component: LoggedIn,
});

const homeRoute = createRoute({
  getParentRoute: () => loggedInRoute,
  path: "/",
  component: Home,
});

const pageRoute = createRoute({
  getParentRoute: () => loggedInRoute,
  path: "/spaces/$space/pages/$page",
  component: PageScreen,
});

/** An image of a space's pages on its own, opened in a tab of its own from the page. */
const imageRoute = createRoute({
  getParentRoute: () => loggedInRoute,
  path: "/spaces/$space/files/$file",
  component: ImageScreen,
});

const settingsRoute = createRoute({
  getParentRoute: () => loggedInRoute,
  path: "/settings",
  // The tab open, or a section: on a phone open on a screen of its own, else its tab open (Settings).
  validateSearch: (search: Record<string, unknown>): { section?: string; tab?: string } => ({
    ...(typeof search.section === "string" && search.section !== "" && { section: search.section }),
    ...(typeof search.tab === "string" && search.tab !== "" && { tab: search.tab }),
  }),
  component: Settings,
});

/** The installed web app's shortcut New page (manifest.webmanifest). */
const newPageRoute = createRoute({
  getParentRoute: () => loggedInRoute,
  path: "/new",
  component: NewPageScreen,
});

/** What another app shared into the installed web app, as the service worker passes it on (public/sw.js). */
const shareRoute = createRoute({
  getParentRoute: () => loggedInRoute,
  path: "/share",
  validateSearch: (search: Record<string, unknown>): { title?: string; text?: string; url?: string } => {
    const shared: { title?: string; text?: string; url?: string } = {};
    for (const name of ["title", "text", "url"] as const) {
      // The router reads "42" or "true" as JSON, which text may well be.
      const value = search[name];
      if (typeof value === "string" ? value !== "" : typeof value === "number" || typeof value === "boolean") {
        shared[name] = String(value);
      }
    }
    return shared;
  },
  component: ShareScreen,
});

const tasksRoute = createRoute({
  getParentRoute: () => loggedInRoute,
  path: "/tasks",
  component: TasksScreen,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  beforeLoad: async () => {
    if (getSession()) throw redirect({ to: "/" });
    if (await needsServer()) throw redirect({ to: "/server" });
  },
  // The desktop app's server, which the login names; null in a browser.
  loader: async () => (desktop ? (await desktop.server.get()).url : null),
  component: Login,
});

const joinRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/join/$token",
  loader: async ({ params, abortController }) => {
    try {
      const { invitedBy, email, confirm } = await api.joinStatus(params.token, abortController.signal);
      // Older servers name no address, and confirm none.
      return { kind: "open", invitedBy, email: email ?? null, confirm: confirm === true } as const;
    } catch (error) {
      return error instanceof ApiError ? ({ kind: "invalid" } as const) : ({ kind: "offline" } as const);
    }
  },
  component: Join,
});

/** A forgotten password: a code by email where the server sends them, else the admin's reset link. */
const forgotRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset",
  beforeLoad: async () => {
    if (getSession()) throw redirect({ to: "/" });
    if (await needsServer()) throw redirect({ to: "/server" });
  },
  // Whether the server emails codes, or null when it can't be reached.
  loader: async () => {
    const status = await api.setupStatus().catch(() => null);
    return status === null ? null : { byEmail: status.resetByEmail === true };
  },
  component: ForgotPassword,
});

/** The admin's reset link: a new password for one account. */
const resetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset/$token",
  loader: async ({ params, abortController }) => {
    try {
      const account = await api.resetStatus(params.token, abortController.signal);
      return { kind: "open", ...account } as const;
    } catch (error) {
      return error instanceof ApiError ? ({ kind: "invalid" } as const) : ({ kind: "offline" } as const);
    }
  },
  component: ResetPassword,
});

/** In the browser: a passkey login for the desktop app, which opens it. */
const desktopLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/desktop-login",
  validateSearch: (search: Record<string, unknown>) => ({
    state: typeof search.state === "string" ? search.state : "",
    challenge: typeof search.challenge === "string" ? search.challenge : "",
  }),
  component: DesktopLogin,
});

/** The desktop app's server, before logging in to it. */
const serverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/server",
  beforeLoad: () => {
    if (!desktop || getSession()) throw redirect({ to: "/" });
  },
  loader: async () => (desktop ? desktop.server.get() : { url: null, suggestion: null }),
  component: Server,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  beforeLoad: async () => {
    if (await needsServer()) throw redirect({ to: "/server" });
  },
  // The setup's state, or null when the server can't be reached.
  loader: async () => {
    try {
      const status = await api.setupStatus();
      if (!status.needed) throw redirect({ to: "/" });
      return status;
    } catch (error) {
      if (isRedirect(error)) throw error;
      return null;
    }
  },
  component: Setup,
});

/** A read-only link, for anyone who has it: its page, then the subpages it shows. No login. */
const sharedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/shared/$token",
  component: SharedScreen,
});

const sharedIndexRoute = createRoute({
  getParentRoute: () => sharedRoute,
  path: "/",
});

const sharedPageRoute = createRoute({
  getParentRoute: () => sharedRoute,
  path: "$page",
});

const routeTree = rootRoute.addChildren([
  loggedInRoute.addChildren([homeRoute, pageRoute, imageRoute, settingsRoute, tasksRoute, newPageRoute, shareRoute]),
  loginRoute,
  joinRoute,
  forgotRoute,
  resetRoute,
  desktopLoginRoute,
  serverRoute,
  setupRoute,
  sharedRoute.addChildren([sharedIndexRoute, sharedPageRoute]),
]);

/**
 * The installed web app on iOS keeps its history in memory and only replaces the browser's entry, so that the browser
 * has no page before or after the one shown: WebKit's own swipes from the edges then have nowhere to go, and the app's
 * (useEdgeSwipe) are the only ones. The address still follows, so a reload opens the same page.
 */
function appHistory(): RouterHistory | undefined {
  if (!installedIos) return undefined;
  const { pathname, search, hash } = window.location;
  const history = createMemoryHistory({ initialEntries: [pathname + search + hash] });
  history.subscribe(({ location }) => window.history.replaceState(null, "", location.href));
  return history;
}

export const router = createRouter({ routeTree, history: appHistory() });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
