/**
 * The pages last opened on this device, the latest first, which the installed web app on a phone offers in its search
 * in place of tabs: kept in localStorage by the account's store name, which logging out forgets (accountKeys.ts).
 */

const MAX = 8;

function key(store: string): string {
  return `sodeli.recentlyOpened.${store}`;
}

export interface OpenedPage {
  space: string;
  page: string;
}

export function recentlyOpened(store: string): OpenedPage[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(store)) ?? "[]");
    return Array.isArray(value)
      ? value.filter(
          (entry): entry is OpenedPage =>
            typeof entry === "object" &&
            entry !== null &&
            typeof (entry as OpenedPage).space === "string" &&
            typeof (entry as OpenedPage).page === "string",
        )
      : [];
  } catch {
    return [];
  }
}

/** Notes a page as opened, at the start of the list. */
export function noteOpened(store: string, opened: OpenedPage): void {
  const list = [
    opened,
    ...recentlyOpened(store).filter((entry) => entry.space !== opened.space || entry.page !== opened.page),
  ].slice(0, MAX);
  try {
    localStorage.setItem(key(store), JSON.stringify(list));
  } catch {
    // Storage blocked: nothing to offer.
  }
}
