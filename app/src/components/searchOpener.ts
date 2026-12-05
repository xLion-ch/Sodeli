/** What opens the search's dialog from elsewhere: the installed web app's bar on a phone (BottomNav). */
export const searchOpeners = new Set<() => void>();

export function openSearch(): void {
  for (const open of searchOpeners) open();
}
