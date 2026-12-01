import { createHash } from "node:crypto";

/**
 * The app page's Content Security Policy in the desktop app: the single-file build's inline script by its SHA-256,
 * and nothing else. connect-src 'self' covers the API, which the protocol handler forwards (protocol.ts).
 *
 * Keep in step with server/src/Http/ContentSecurityPolicy.php, which builds the same policy for the web.
 */
export function contentSecurityPolicy(html: string): string {
  const hashes = new Set<string>();
  // The first "</script>" ends a script: the build escapes the ones inside its code as "<\/script>".
  for (const [, script] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    if (script) hashes.add(`'sha256-${createHash("sha256").update(script, "utf8").digest("base64")}'`);
  }
  const scripts = hashes.size === 0 ? "'none'" : [...hashes].join(" ");

  return [
    "default-src 'self'",
    `script-src ${scripts}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
