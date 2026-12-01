import { personalSpace } from "./favorites";
import type { LocalStore } from "./store";

/**
 * The account's own settings, the same on all its devices: one record of type "settings" in its personal space, which
 * no one else reads, as favourites are (favorites.ts). Each setting is a field of its own, so that changing two on two
 * devices keeps both.
 */
export interface AccountSettings {
  /** How many of the last edited pages Home lists: 0 to RECENT_MAX. */
  recentPages: number;
  /** Whether pages hide their checked check list items. */
  hideCompletedTasks: boolean;
  /** Whether tasks' reminders come by email too, where the server sends emails: off unless turned on. */
  emailReminders: boolean;
}

export const RECENT_MAX = 5;
export const DEFAULT_SETTINGS: AccountSettings = {
  recentPages: RECENT_MAX,
  hideCompletedTasks: false,
  emailReminders: false,
};

const TYPE = "settings";
const ID = "settings";

/** The account's settings, the defaults for those it hasn't set (or while the device doesn't know its space yet). */
export async function loadAccountSettings(store: LocalStore): Promise<AccountSettings> {
  const personal = await personalSpace(store);
  const fields = personal === null ? {} : ((await store.get(personal, ID))?.fields ?? {});
  const { recentPages, hideCompletedTasks, emailReminders } = fields;
  return {
    recentPages:
      typeof recentPages === "number" && Number.isInteger(recentPages)
        ? Math.min(Math.max(recentPages, 0), RECENT_MAX)
        : DEFAULT_SETTINGS.recentPages,
    hideCompletedTasks:
      typeof hideCompletedTasks === "boolean" ? hideCompletedTasks : DEFAULT_SETTINGS.hideCompletedTasks,
    emailReminders: emailReminders === true,
  };
}

/**
 * Changes some of the account's settings. False while the device doesn't know where they go. `language`, the
 * device's ("en", "de", "fr", "it"), is what the server writes the account's emails in.
 */
export async function changeAccountSettings(
  store: LocalStore,
  change: Partial<AccountSettings> & { language?: string },
): Promise<boolean> {
  const personal = await personalSpace(store);
  if (personal === null) return false;
  await store.write(personal, ID, TYPE, { ...change });
  return true;
}
