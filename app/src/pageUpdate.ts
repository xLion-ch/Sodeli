import { useSyncExternalStore } from "react";

/**
 * A newer build of the page, which the service worker (public/sw.js) has kept since this one started: the web app opens
 * from the service worker's copy at once and only then asks the server, so a new build shows after a reload, which
 * PageUpdateNotice offers. Builds are told apart by <meta name="sodeli-build"> (vite.config.ts).
 */

let ready = false;
const listeners = new Set<() => void>();

/** This page's build, empty in development. */
export function ownBuild(): string {
  return document.querySelector<HTMLMetaElement>('meta[name="sodeli-build"]')?.content ?? "";
}

/** Whether a message from the service worker names a build other than this page's. */
export function isOtherBuild(message: unknown, own: string): boolean {
  if (typeof message !== "object" || message === null) return false;
  const { type, build } = message as { type?: unknown; build?: unknown };
  return type === "sodeli-build" && typeof build === "string" && build !== "" && own !== "" && build !== own;
}

/**
 * Listens to the service worker, from the start: it tells every open page of the build it keeps when that changes, and
 * a page that asks (it may have changed before the page listened).
 */
export function watchForNewerPage(): void {
  const own = ownBuild();
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent) => {
    if (ready || !isOtherBuild(event.data, own)) return;
    ready = true;
    for (const listener of listeners) listener();
  });
  void navigator.serviceWorker.ready.then((registration) => {
    (navigator.serviceWorker.controller ?? registration.active)?.postMessage({ type: "sodeli-build?" });
  });
}

export function useNewerPage(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => ready,
  );
}
