/**
 * What the app keeps of an account in localStorage, beside its local store: keys named `sodeli.<what>.<store name>`,
 * some with more after a dot, such as the open tabs, the space last open, the pages expanded, the views, the reminders
 * shown, and the journals of edits not saved yet (editor/pageSync.ts). The device's own, such as the sidebar or the
 * PDF export's choices, have no store name and stay.
 */
const ACCOUNT_KEY = /^sodeli\.[A-Za-z]+\.(sodeli-\d+)(?:\.|$)/;

/** Removes the keys of the account whose store is `name`, or, with `except`, of every account but that one. */
export function forgetAccountKeys(which: { name: string } | { except: string } | "all"): void {
  let keys: string[];
  try {
    keys = Object.keys(localStorage);
  } catch {
    return;
  }
  for (const key of keys) {
    const account = ACCOUNT_KEY.exec(key)?.[1];
    if (account === undefined) continue;
    const forget = which === "all" ? true : "name" in which ? account === which.name : account !== which.except;
    if (forget) localStorage.removeItem(key);
  }
}
