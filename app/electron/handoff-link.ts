/** The link the server's /desktop-login page opens to hand a login to the app: sodeli://auth?code=…&state=…. */
export function parseHandoffLink(url: string): { code: string; state: string } | null {
  if (!URL.canParse(url)) return null;
  const link = new URL(url);
  const code = link.searchParams.get("code");
  const state = link.searchParams.get("state");
  if (link.protocol !== "sodeli:" || link.host !== "auth" || !code || !state) return null;
  return /^[\w-]{43}$/.test(code) && /^[\w-]{43}$/.test(state) ? { code, state } : null;
}

/** A link among a launch's arguments, as Windows and Linux pass it to the app. */
export function linkInArgv(argv: readonly string[]): string | undefined {
  return argv.find((arg) => arg.startsWith("sodeli://"));
}
