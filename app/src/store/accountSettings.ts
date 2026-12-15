import { readLanguage } from "../i18n/chosen";
import type { Language } from "../i18n/texts";
import { personalSpace } from "./favorites";
import type { LocalStore } from "./store";

/**
 * The account's own settings, the same on all its devices: one record of type "settings" in its personal space, which
 * no one else reads, as favourites are (favorites.ts). Each setting is a field of its own, so that changing two on two
 * devices keeps both.
 */
export interface AccountSettings {
  /** The app's language, or null for each device's own. */
  appLanguage: Language | null;
  /** How many of the last edited pages Home lists: 0 to RECENT_MAX. */
  recentPages: number;
  /**
   * Whether pages hide their checked check list items, from before each page had its own choice (completedTasks.ts):
   * what pages without one follow. Nothing sets it any more.
   */
  hideCompletedTasks: boolean;
  /** Whether tasks' reminders come by email too, where the server sends emails: off unless turned on. */
  emailReminders: boolean;
  /** The ids of Sodeli's replacements while typing that are turned off (editor/textReplacements.ts). */
  replacementsOff: string[];
  /** The account's own replacements while typing, in its order. */
  ownReplacements: { from: string; to: string }[];
}

export const RECENT_MAX = 5;
export const DEFAULT_SETTINGS: AccountSettings = {
  appLanguage: null,
  recentPages: RECENT_MAX,
  hideCompletedTasks: false,
  emailReminders: false,
  replacementsOff: [],
  ownReplacements: [],
};

/** At most this many of the account's own replacements, each at most so long. */
export const OWN_REPLACEMENTS_MAX = 200;
export const REPLACEMENT_FROM_MAX = 32;
export const REPLACEMENT_TO_MAX = 500;

const TYPE = "settings";
const ID = "settings";

/** The account's settings, the defaults for those it hasn't set (or while the device doesn't know its space yet). */
export async function loadAccountSettings(store: LocalStore): Promise<AccountSettings> {
  const personal = await personalSpace(store);
  const fields = personal === null ? {} : ((await store.get(personal, ID))?.fields ?? {});
  const { appLanguage, recentPages, hideCompletedTasks, emailReminders, replacementsOff, ownReplacements } = fields;
  return {
    appLanguage: readLanguage(appLanguage),
    recentPages:
      typeof recentPages === "number" && Number.isInteger(recentPages)
        ? Math.min(Math.max(recentPages, 0), RECENT_MAX)
        : DEFAULT_SETTINGS.recentPages,
    hideCompletedTasks:
      typeof hideCompletedTasks === "boolean" ? hideCompletedTasks : DEFAULT_SETTINGS.hideCompletedTasks,
    emailReminders: emailReminders === true,
    replacementsOff: Array.isArray(replacementsOff)
      ? replacementsOff.filter((id): id is string => typeof id === "string")
      : [],
    ownReplacements: readOwnReplacements(ownReplacements),
  };
}

/** The account's own replacements as stored, without any that isn't one. */
function readOwnReplacements(value: unknown): { from: string; to: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is { from: string; to: string } =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { from?: unknown }).from === "string" &&
        typeof (item as { to?: unknown }).to === "string",
    )
    .map(({ from, to }) => ({ from: from.slice(0, REPLACEMENT_FROM_MAX), to: to.slice(0, REPLACEMENT_TO_MAX) }))
    .slice(0, OWN_REPLACEMENTS_MAX);
}

/**
 * Changes some of the account's settings. False while the device doesn't know where they go. `language`, the
 * account's choice, else the device's, is what the server writes the account's emails in.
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
