// The web app's service worker: it keeps the last index.html the server answered, so that the app opens without the
// server, with the local store it then reads. Every path is the same page (UiAction), so one copy serves
// them all. Online, the server's page always comes first, so an update shows at once. The API is never touched.
// It also shows tasks' reminders, which the server sends as Web Push (src/reminders/push.ts), and opens the task's
// page when one is clicked. The desktop app ships the page itself and has no service worker.

const CACHE = "sodeli-app";
const PAGE = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(PAGE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(PAGE, copy)));
        }
        return response;
      })
      .catch(() => caches.match(PAGE).then((cached) => cached ?? Response.error())),
  );
});

// A reminder: {title, body, url, tag}, as the server's ReminderSender sends it.
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // Not one of the server's: shown as a plain reminder.
  }
  const title = typeof message.title === "string" && message.title !== "" ? message.title : "Sodeli";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof message.body === "string" ? message.body : "",
      tag: typeof message.tag === "string" ? message.tag : undefined,
      icon: "/app-icons/icon-192.png",
      data: { url: typeof message.url === "string" && message.url.startsWith("/") ? message.url : "/" },
    }),
  );
});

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
