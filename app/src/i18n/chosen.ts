import { getSession } from "../auth/session";
import { databaseName } from "../store/db";
import { type Language, LANGUAGES } from "./texts";

/**
 * The language the account chose in its settings (store/accountSettings.ts), as this device last knew it: kept in
 * localStorage by the account's store name, which logging out forgets (store/accountKeys.ts), so that the page knows
 * it as it starts, before the store opens.
 */
function key(store: string): string {
  return `sodeli.language.${store}`;
}

/** The logged-in account's language on this device, or null for the browser's or the system's. */
export function chosenLanguage(): Language | null {
  const session = getSession();
  if (!session) return null;
  try {
    return readLanguage(localStorage.getItem(key(databaseName(session.user.id))));
  } catch {
    return null;
  }
}

/** Keeps the account's language for the page's next start. */
export function rememberLanguage(store: string, language: Language | null): void {
  try {
    if (language === null) localStorage.removeItem(key(store));
    else localStorage.setItem(key(store), language);
  } catch {
    // No localStorage: the page follows the browser's languages.
  }
}

/** One of the app's languages, or null for anything else. */
export function readLanguage(value: unknown): Language | null {
  return LANGUAGES.find((language) => language === value) ?? null;
}
