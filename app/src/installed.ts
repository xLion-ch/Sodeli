import { desktop } from "./desktop";

/**
 * Whether the page runs as the installed web app, from the Home Screen or as an installed app of the browser, rather
 * than in a browser's tab or the desktop app. iOS tells by `navigator.standalone`, the others by the display mode.
 */
export const installed =
  !desktop &&
  (window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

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
