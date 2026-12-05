// The web app's service worker: it keeps the last index.html the server answered, and opens the app from it at once,
// on a slow connection as without the server; the app then reads its local store. Every path is the same page
// (UiAction), so one copy serves them all. Meanwhile it asks the server for the page again, which answers a 304 while
// the build is the same (its ETag); a new build replaces the copy, and the open pages hear of it and offer to reload
// (src/pageUpdate.ts). Pages tell builds apart by <meta name="sodeli-build"> (vite.config.ts). The API is never touched.
// It takes what another app shares into the installed web app, the manifest's share target, a POST to /share, and
// passes it on to the app's /share as its query, where the app asks where its page goes (src/screens/Capture.tsx).
// It also shows tasks' reminders, which the server sends as Web Push (src/reminders/push.ts), and opens the task's
// page when one is clicked. The desktop app ships the page itself and has no service worker.

const CACHE = "sodeli-app";
const PAGE = "/";
// The kept page's build, in a header of its own, so that it's known without reading the page's megabytes.
const BUILD = "X-Sodeli-Build";

self.addEventListener("install", (event) => {
  event.waitUntil(refresh().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method === "POST" && new URL(request.url).pathname === SHARE) {
    event.respondWith(shared(request));
    return;
  }
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  event.respondWith(
    caches.match(PAGE).then((cached) => {
      if (cached) {
        event.waitUntil(refresh());
        return cached;
      }
      return fetch(request).then((response) => {
        if (response.ok) event.waitUntil(keep(response.clone()).catch(() => undefined));
        return response;
      });
    }),
  );
});

// A page asks which build is kept, when it starts: the answer to a refresh may have come before it listened.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "sodeli-build?" || !event.source) return;
  const source = event.source;
  event.waitUntil(
    caches.match(PAGE).then((cached) => {
      const build = cached?.headers.get(BUILD);
      if (build) source.postMessage({ type: "sodeli-build", build });
    }),
  );
});

const SHARE = "/share";

/** A share's title, text and link, from the form the system posts, as the query of the app's /share. */
async function shared(request) {
  const query = new URLSearchParams();
  try {
    const form = await request.formData();
    for (const name of ["title", "text", "url"]) {
      const value = form.get(name);
      if (typeof value === "string" && value !== "") query.set(name, value);
    }
  } catch {
    // Not a form: the app's /share then has nothing, and goes home.
  }
  return Response.redirect(`${SHARE}?${query}`, 303);
}

let refreshing = null;

/** Asks the server for the page, keeps it if it's another, and tells the open pages its build. One at a time. */
function refresh() {
  refreshing ??= (async () => {
    try {
      // no-cache: the browser asks the server with the ETag of the copy in its HTTP cache; a 304 comes here as that copy.
      const response = await fetch(PAGE, { cache: "no-cache" });
      if (!response.ok) return;
      const cached = await caches.match(PAGE);
      const etag = response.headers.get("ETag");
      if (cached?.headers.get(BUILD) && etag && cached.headers.get("ETag") === etag) return;
      const build = await keep(response);
      if (!build || build === cached?.headers.get(BUILD)) return;
      const windows = await self.clients.matchAll({ type: "window" });
      for (const client of windows) client.postMessage({ type: "sodeli-build", build });
    } catch {
      // Offline, or the server away: the copy stays.
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Keeps the page, with its build in a header, and returns the build. */
async function keep(response) {
  const html = await response.text();
  const build = /<meta name="sodeli-build" content="([^"]+)"/.exec(html)?.[1] ?? "";
  const headers = new Headers(response.headers);
  // Its text is decoded: the copy has no encoding, and its own length.
  headers.delete("Content-Encoding");
  headers.delete("Content-Length");
  headers.set(BUILD, build);
  const cache = await caches.open(CACHE);
  await cache.put(PAGE, new Response(html, { status: 200, headers }));
  return build;
}

// A reminder: {title, body, url, tag}, as the server's ReminderSender sends it; or, of an encrypted page,
// {sealed, space, record, url, tag}, whose text this opens with the reminders key the app keeps in the account's
// IndexedDB (src/crypto/keyStore.ts), or else says only that a task is due.
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // Not one of the server's: shown as a plain reminder.
  }
  event.waitUntil(
    (async () => {
      if ("sealed" in message) message = { ...message, ...(await openReminder(message)) };
      const title = typeof message.title === "string" && message.title !== "" ? message.title : "Sodeli";
      await self.registration.showNotification(title, {
        body: typeof message.body === "string" ? message.body : "",
        tag: typeof message.tag === "string" ? message.tag : undefined,
        icon: "/app-icons/icon-192.png",
        data: { url: typeof message.url === "string" && message.url.startsWith("/") ? message.url : "/" },
      });
    })(),
  );
});

/** A sealed reminder's {title, body}, or "A task is due" in the browser's language where it can't be opened. */
async function openReminder({ sealed, space, record }) {
  try {
    const key = await remindersKey();
    if (key && typeof sealed === "string" && sealed.startsWith("enc1:")) {
      const bytes = Uint8Array.from(atob(sealed.slice(5).replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
      );
      const plain = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: bytes.subarray(0, 12),
          additionalData: new TextEncoder().encode(`sodeli:reminder:${space}:${record}`),
        },
        key,
        bytes.subarray(12),
      );
      const { title, body } = JSON.parse(new TextDecoder().decode(plain));
      if (typeof title === "string") return { title: title || body || "Sodeli", body: title ? body : "" };
    }
  } catch {
    // No key on this device, or not this account's: the plain message below.
  }
  const language = (self.navigator.language || "en").slice(0, 2);
  const due = { de: "Eine Aufgabe ist fällig", fr: "Une tâche arrive à échéance", it: "Un compito è in scadenza" };
  return { title: due[language] ?? "A task is due", body: "" };
}

/** The reminders key the app keeps: the one account's database on this device, sodeli-<id>. */
async function remindersKey() {
  const databases = typeof indexedDB.databases === "function" ? await indexedDB.databases() : [];
  for (const { name } of databases) {
    if (!name || !/^sodeli-\d+$/.test(name)) continue;
    const key = await new Promise((resolve) => {
      const request = indexedDB.open(name);
      request.onerror = () => resolve(null);
      request.onsuccess = () => {
        const db = request.result;
        try {
          const get = db.transaction("meta").objectStore("meta").get("encryption");
          get.onsuccess = () => resolve(get.result?.keys?.reminders ?? null);
          get.onerror = () => resolve(null);
        } catch {
          resolve(null);
        } finally {
          db.close();
        }
      };
    });
    if (key) return key;
  }
  return null;
}

// A click opens the task's page: in a window of the app that's open, else in a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) return open.focus().then((client) => client.navigate(url));
      return self.clients.openWindow(url);
    }),
  );
});
