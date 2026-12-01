/**
 * A server's address as people type it, such as "notes.example.ch" or "https://notes.example.ch/login", as the
 * origin the API lives under, such as "https://notes.example.ch". HTTPS unless it says http, and only http or https.
 * Null when it can't be one.
 */
export function parseServerUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (input === "" || input.length > 2048) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}
