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

/**
 * Whether the app may use a server at this origin (parseServerUrl()): any by HTTPS, by plain http only one on this
 * computer or the local network, where nobody on the way reads the password and the device's token. Such as
 * localhost, a private address (10.x, 172.16–31.x, 192.168.x, 169.254.x, fc00::/7, fe80::/10) or a name of the
 * local network (.local, .home.arpa).
 */
export function isSafeServerUrl(origin: string): boolean {
  const url = new URL(origin);
  if (url.protocol === "https:") return true;
  if (url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || [".localhost", ".local", ".home.arpa"].some((suffix) => host.endsWith(suffix))) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return (
      a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
    );
  }
  if (host.startsWith("[") && host.endsWith("]")) {
    const ipv6 = host.slice(1, -1);
    return ipv6 === "::1" || /^f[cd][0-9a-f]{0,2}:/.test(ipv6) || /^fe[89ab][0-9a-f]?:/.test(ipv6);
  }
  return false;
}
