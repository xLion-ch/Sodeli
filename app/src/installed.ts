import { desktop } from "./desktop";

/**
 * Whether the page runs as the installed web app, from the Home Screen or as an installed app of the browser, rather
 * than in a browser's tab or the desktop app. iOS tells by `navigator.standalone`, the others by the display mode.
 */
export const installed =
  typeof window !== "undefined" &&
  !desktop &&
  (window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

/**
 * The installed web app on iOS or iPadOS, whose WebKit goes back and forward in the browser's history by a swipe from
 * an edge, which the page can't reliably prevent.
 */
export const installedIos =
  installed &&
  typeof navigator !== "undefined" &&
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * Whether the device is a phone: the screen's shorter side is under 600 px. Phones are at most about 440 px, the
 * smallest iPad 744 px. The screen's size, unlike the window's, doesn't change with rotation, Split View or a narrow
 * window, and unlike the pointer or the user agent it tells an iPad from a phone. What's for phones only depends on
 * this; an iPad, a narrow desktop window and the desktop app behave as the desktop does.
 */
export const phone =
  typeof window !== "undefined" && !desktop && Math.min(window.screen.width, window.screen.height) < 600;

/**
 * The installed web app on a phone, which has a bar of its own at the foot (BottomNav) in place of the tabs, and its
 * header the page's back, title and menu.
 */
export const phoneApp = installed && phone;

/**
 * The installed web app on an iPad, whose window controls iPadOS draws over the top left of the page, where the
 * header's burger and tabs would be.
 */
export const ipadApp = installedIos && !phone;

/** The room the header leaves at its left for an iPad's window controls (ipadApp). */
export const WINDOW_CONTROLS_WIDTH = 72;

/** Puts `sodeli-phone` on the root element of a phone, for the CSS that's for phones only. */
export function markPhone(): void {
  document.documentElement.classList.add("sodeli-phone");
}

/**
 * The installed web app doesn't zoom, as an app doesn't: neither by pinching nor by a double tap, nor as iOS does when
 * a field with small text takes the focus. A browser's tab still zooms, for whoever needs it.
 */
export function preventZoom(): void {
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute(
      "content",
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
    );
  // Pinching and double taps, in the browsers that follow touch-action; iOS's Safari pinches regardless, but for this.
  document.documentElement.style.touchAction = "pan-x pan-y";
  document.addEventListener("gesturestart", (event) => event.preventDefault());
}
