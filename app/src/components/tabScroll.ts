/**
 * Where each tab was scrolled to as it was left, by its id, so that coming back to it shows the same place: a tab's
 * screen loads again as it's shown (the page's blocks come from IndexedDB), so it's scrolled there once it's tall
 * enough. Kept while the app is open.
 */
const positions = new Map<string, number>();

/** How long a tab shown waits for its screen to be tall enough, at most. */
const WAIT = 2_000;

let cancel: (() => void) | null = null;

/** Keeps where the tab is scrolled to, as it's left. */
export function leaveTab(id: string): void {
  cancel?.();
  positions.set(id, window.scrollY);
}

/** Forgets a tab's place, as it's closed. */
export function forgetTab(id: string): void {
  positions.delete(id);
}

/**
 * Scrolls a tab shown back to where it was, once its screen is tall enough, and keeps it there while the screen
 * settles (the router scrolls to the top as it navigates). The reader scrolling, clicking or typing ends it.
 */
export function showTab(id: string): void {
  cancel?.();
  const target = positions.get(id) ?? 0;
  if (target <= 0) return;
  const started = performance.now();
  let frame = 0;
  let settled = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of ["wheel", "touchstart", "keydown", "mousedown"] as const)
      window.removeEventListener(type, stop, true);
    if (cancel === stop) cancel = null;
  };
  const step = () => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room >= target && Math.abs(window.scrollY - target) > 1) {
      window.scrollTo({ top: target, behavior: "instant" });
      settled = 0;
    } else if (room >= target) settled++;
    // There, and still there a few frames on: the screen has settled.
    if (settled >= 10 || performance.now() - started > WAIT) return stop();
    frame = requestAnimationFrame(step);
  };
  for (const type of ["wheel", "touchstart", "keydown", "mousedown"] as const)
    window.addEventListener(type, stop, true);
  cancel = stop;
  frame = requestAnimationFrame(step);
}
