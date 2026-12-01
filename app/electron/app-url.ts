/**
 * Whether a URL is on the app's own page: the same protocol and host as where the app started. Not by origin, since
 * Node's URL gives every custom scheme, sodeli:// among them, the origin "null".
 */
export function isAppUrl(url: string, startUrl: string): boolean {
  if (!URL.canParse(url)) return false;
  const page = new URL(url);
  const start = new URL(startUrl);
  return page.protocol === start.protocol && page.host === start.host;
}
