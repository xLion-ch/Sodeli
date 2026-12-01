import { useSyncExternalStore } from "react";
import type { User } from "../api/client";

/**
 * Who is logged in on this device: the device's token and its user, kept in localStorage, so the app opens logged in
 * after any time offline. The token lasts until logout or until its user revokes the device.
 */
export interface Session {
  token: string;
  user: User;
}

const KEY = "sodeli.session";
const listeners = new Set<() => void>();
let current: Session | null = read();

export function getSession(): Session | null {
  return current;
}

export function setSession(session: Session | null): void {
  current = session;
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage may be blocked: the session then lasts as long as the page.
  }
  for (const listener of listeners) listener();
}

// Logging in or out in another tab does so here too.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY && event.key !== null) return;
    current = read();
    for (const listener of listeners) listener();
  });
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, getSession);
}

function read(): Session | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return isSession(value) ? value : null;
  } catch {
    return null;
  }
}

function isSession(value: unknown): value is Session {
  if (typeof value !== "object" || value === null) return false;
  const { token, user } = value as Partial<Session>;
  return typeof token === "string" && typeof user === "object" && user !== null && typeof user.id === "number";
}
