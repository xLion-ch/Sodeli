import { useSyncExternalStore } from "react";
import { api } from "../api/client";
import { forgetPush } from "../reminders/push";
import { databaseName, deleteDatabase } from "../store/db";
import { LocalStore } from "../store/store";
import { push } from "../store/sync";
import { apiServer } from "../store/apiServer";
import { getSession, setSession } from "./session";

/**
 * Logging out deletes the account's local store from this device. Changes not pushed yet would go with
 * it, so requestLogout() first asks, in LogoutModal, whether to sync them or to lose them.
 */

/** A logout waiting for an answer: how many changes wait, and what settles requestLogout(). */
type Ask = { pending: number; resolve: () => void } | null;

let asking: Ask = null;
const listeners = new Set<() => void>();

function setAsking(value: Ask): void {
  asking = value;
  for (const listener of listeners) listener();
}

/** The logout waiting for an answer, which LogoutModal shows. */
export function useLogoutQuestion(): Ask {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => asking,
  );
}

/** Logs out, after asking what to do with changes not pushed yet, if there are any. Settles once done or cancelled. */
export async function requestLogout(): Promise<void> {
  const session = getSession();
  if (!session) return;
  const pending = await countPending(session.user.id);
  if (pending === 0) return logout();
  return new Promise((resolve) => setAsking({ pending, resolve }));
}

/** Pushes the outbox, then logs out. Throws, still logged in, when the push fails. */
export async function syncAndLogout(): Promise<void> {
  const session = getSession();
  if (session) {
    const store = await LocalStore.open(session.user.id);
    try {
      await push(store, apiServer);
    } finally {
      store.close();
    }
  }
  await logout();
}

/** Answers the question: the logout went ahead (after logout()) or was cancelled. */
export function closeLogoutQuestion(): void {
  asking?.resolve();
  setAsking(null);
}

/**
 * Logs this device out: on the server, so its token stops working, and here, deleting the account's local store.
 * Offline, it's logged out here only, and its token lasts until its user revokes the device from another one.
 */
export async function logout(): Promise<void> {
  const session = getSession();
  // The browser's reminders went to this account: the next one here asks for its own.
  await forgetPush().catch(() => {});
  try {
    await api.logout();
  } catch {
    // Offline, or the token is gone already.
  }
  setSession(null);
  if (asking) closeLogoutQuestion();
  // The open store lets go of the database as it's deleted (db.ts), here and in other tabs.
  if (session) await deleteDatabase(databaseName(session.user.id)).catch(() => {});
}

async function countPending(userId: number): Promise<number> {
  try {
    const store = await LocalStore.open(userId);
    try {
      return await store.pending();
    } finally {
      store.close();
    }
  } catch {
    return 0;
  }
}
