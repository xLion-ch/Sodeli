import { useSyncExternalStore } from "react";
import { api } from "../api/client";
import { loadStoredEncryption } from "../crypto/keyStore";
import { flushOpenPages } from "../editor/pageSync";
import { forgetPush } from "../reminders/push";
import { forgetAccountKeys } from "../store/accountKeys";
import { databaseName, deleteDatabase } from "../store/db";
import { LocalStore } from "../store/store";
import { push } from "../store/sync";
import { apiServer } from "../store/apiServer";
import { getSession, setSession } from "./session";

/**
 * Logging out deletes the account's local store from this device, and what localStorage keeps of it
 * (store/accountKeys.ts), so requestLogout() asks first, in LogoutModal: it says so, and that the encryption key goes
 * too where the account has one; where changes aren't pushed yet, it offers to sync them first, or to lose them.
 */

/** A logout waiting for an answer: how many changes wait, whether the key goes too, and what settles requestLogout(). */
type Ask = { pending: number; encrypted: boolean; resolve: () => void } | null;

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

/** Logs out once its user agrees, asked what to do with changes not pushed yet, if any. Settles once done or cancelled. */
export async function requestLogout(): Promise<void> {
  const session = getSession();
  if (!session) return;
  // What's typed in an open page and not saved yet goes into the store first, so that it counts as waiting.
  await flushOpenPages();
  const { pending, encrypted } = await localState(databaseName(session.user.id));
  return new Promise((resolve) => setAsking({ pending, encrypted, resolve }));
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
 * Logs this device out: on the server, so its token stops working, and here, deleting the account's local store and
 * its keys in localStorage. Offline, it's logged out here only, and its token lasts until its user revokes the device
 * from another one, or it expires.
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
  if (session) {
    const name = databaseName(session.user.id);
    await deleteDatabase(name).catch(() => {});
    // After the store: what's typed as the page closes goes to a journal (editor/pageSync.ts), which goes too.
    forgetAccountKeys({ name });
  }
}

/** How many changes an account's local store has that the server doesn't, and whether it holds a key. */
export async function localState(name: string): Promise<{ pending: number; encrypted: boolean }> {
  try {
    const store = await LocalStore.openNamed(name);
    try {
      return { pending: await store.pending(), encrypted: (await loadStoredEncryption(store)) !== null };
    } finally {
      store.close();
    }
  } catch {
    return { pending: 0, encrypted: false };
  }
}
