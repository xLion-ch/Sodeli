import { useEffect, useRef } from "react";
import { desktop } from "../desktop";
import { isApplePlatform, matches } from "./keys";
import { type Action, isAction, keysOf, SHORTCUTS } from "./shortcuts";

/** Whether this device's keyboard has Cmd: the desktop app knows its system, a browser says it in its platform. */
export const apple: boolean = desktop
  ? desktop.platform === "darwin"
  : typeof navigator !== "undefined" && isApplePlatform(navigator.platform);

export const host: "desktop" | "web" = desktop ? "desktop" : "web";

type Handler = (event: KeyboardEvent | null) => void;

/** The handlers of each action, the latest registered first: a page's shortcut wins over the shell's. */
const handlers = new Map<Action, Handler[]>();
let installed = false;

/**
 * Runs `handler` for `action`'s keys (shortcuts.ts) while the component is mounted and `enabled`. The event is null
 * when the desktop app's menu chose it. Keys an editor or a field took already (defaultPrevented) aren't shortcuts.
 */
export function useShortcut(action: Action, handler: Handler, enabled = true): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    install();
    const run: Handler = (event) => latest.current(event);
    handlers.set(action, [run, ...(handlers.get(action) ?? [])]);
    return () => {
      handlers.set(
        action,
        (handlers.get(action) ?? []).filter((other) => other !== run),
      );
    };
  }, [action, enabled]);
}

/** Runs the action's current handler, if any: true if there was one. */
export function runShortcut(action: Action, event: KeyboardEvent | null = null): boolean {
  const handler = handlers.get(action)?.[0];
  if (!handler) return false;
  handler(event);
  return true;
}

function install(): void {
  if (installed) return;
  installed = true;
  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    for (const shortcut of SHORTCUTS) {
      // The desktop menu's items have their keys: it sends them here, through onShortcut.
      if (shortcut.local || (host === "desktop" && shortcut.menu)) continue;
      if (!handlers.get(shortcut.action)?.length) continue;
      if (keysOf(shortcut, host, apple).some((keys) => matches(keys, event, apple))) {
        event.preventDefault();
        runShortcut(shortcut.action, event);
        return;
      }
    }
  });
  desktop?.onShortcut((action) => {
    if (isAction(action)) runShortcut(action);
  });
}
