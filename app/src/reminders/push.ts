import { api } from "../api/client";
import { desktop } from "../desktop";

/**
 * Tasks' reminders in the browser, as Web Push: the server sends them when an outside cron calls it (config.php's
 * reminders_token), to every device that subscribed here with the server's key; the service worker (sw.js) shows
 * them, and a click opens the task's page. The desktop app has no push service and notifies by itself
 * (desktopReminders.ts).
 */
export type PushState = "unsupported" | "blocked" | "off" | "on";

/** Whether this browser can take reminders: a service worker, Web Push and notifications, on https or localhost. */
export function pushSupported(): boolean {
  return (
    !desktop &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return pushSupported() ? navigator.serviceWorker.getRegistration() : undefined;
}

/** Whether this device takes reminders now. */
export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const subscription = await (await registration())?.pushManager.getSubscription();
  return subscription && Notification.permission === "granted" ? "on" : "off";
}

/** Asks for notifications, subscribes with the server's key, and tells the server. */
export async function enablePush(publicKey: string): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if ((await Notification.requestPermission()) !== "granted") return "blocked";
  const ready = await navigator.serviceWorker.ready;
  const key = fromBase64Url(publicKey);
  let subscription = await ready.pushManager.getSubscription();
  if (subscription && !sameKey(subscription, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api.subscribePush(wire(subscription));
  return "on";
}

/** No more reminders here: unsubscribed, and the server told. */
export async function disablePush(): Promise<void> {
  await (await (await registration())?.pushManager.getSubscription())?.unsubscribe();
  await api.unsubscribePush();
}

/**
 * Tells the server this device's subscription again, as the app starts: the server may have lost it (restored from a
 * backup), or its key may have changed, which needs a new one. Nothing while the device takes no reminders.
 */
export async function renewPush(publicKey: string | null): Promise<void> {
  if ((await pushState()) !== "on") return;
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (!subscription) return;
  if (publicKey === null) return;
  if (!sameKey(subscription, fromBase64Url(publicKey))) {
    await enablePush(publicKey);
    return;
  }
  await api.subscribePush(wire(subscription));
}

/** Drops the browser's subscription as the device logs out: the next account here asks for its own. */
export async function forgetPush(): Promise<void> {
  await (await (await registration())?.pushManager.getSubscription())?.unsubscribe();
}

function wire(subscription: PushSubscription): { endpoint: string; p256dh: string; auth: string } {
  const key = (name: PushEncryptionKeyName) => {
    const bytes = subscription.getKey(name);
    return bytes ? toBase64Url(new Uint8Array(bytes)) : "";
  };
  return { endpoint: subscription.endpoint, p256dh: key("p256dh"), auth: key("auth") };
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options.applicationServerKey;
  return current !== null && toBase64Url(new Uint8Array(current)) === toBase64Url(key);
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
