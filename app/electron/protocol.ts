import { net, protocol } from "electron";
import fs from "node:fs/promises";
import { contentSecurityPolicy } from "./csp.js";

/**
 * sodeli://app/ serves the single-file build at every path, as the server does, and forwards sodeli://app/api/… to
 * the server's /api/…. So the page has one origin, calls its API at /api as on the web, and needs no CORS.
 */
export const SCHEME = "sodeli";
export const APP_URL = `${SCHEME}://app/`;

/** Before the app is ready. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ]);
}

export function handleProtocol(indexFile: string, serverUrl: () => string | null): void {
  let page: Promise<string> | null = null;

  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.host !== "app") return new Response("Not found", { status: 404 });

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const server = serverUrl();
      if (!server) return Response.json({ error: "no-server" }, { status: 503 });
      return net.fetch(new URL(url.pathname + url.search, server).href, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        // @ts-expect-error -- Node's fetch needs it for a streamed body; Chromium's ignores it
        duplex: "half",
        credentials: "include",
        redirect: "manual",
      });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    page ??= fs.readFile(indexFile, "utf8");
    const html = await page;
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": contentSecurityPolicy(html),
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
