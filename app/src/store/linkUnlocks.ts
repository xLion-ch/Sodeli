/**
 * The unlocks this browser got for links that ask for a password (SharedScreen), so that the password is typed once
 * in 30 days, not on every visit. Kept by the start of the link's token, as the link's pages' store is named: enough
 * to tell links apart, not to use one. The server ends an unlock early where the password changes: the link then
 * asks again.
 */
const PREFIX = "sodeli.linkUnlock.";

function key(token: string): string {
  return PREFIX + token.slice(0, 8);
}

/** The unlock saved for a link, unless it ended. */
export function savedUnlock(token: string, storage: Storage = localStorage, now: number = Date.now()): string | null {
  try {
    const saved = JSON.parse(storage.getItem(key(token)) ?? "null") as { unlock?: unknown; expiresAt?: unknown } | null;
    if (typeof saved?.unlock === "string" && typeof saved.expiresAt === "string" && Date.parse(saved.expiresAt) > now) {
      return saved.unlock;
    }
  } catch {
    // Not as it was saved: as if none.
  }
  storage.removeItem(key(token));
  return null;
}

export function saveUnlock(token: string, unlock: string, expiresAt: string, storage: Storage = localStorage): void {
  storage.setItem(key(token), JSON.stringify({ unlock, expiresAt }));
}

export function forgetUnlock(token: string, storage: Storage = localStorage): void {
  storage.removeItem(key(token));
}
