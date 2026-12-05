import { useEffect } from "react";
import { router } from "../router";

/** How far from an edge a swipe from it starts, in pixels. */
const EDGE = 30;
/** How far a finger goes sideways before it counts as a swipe. */
const DISTANCE = 50;
/**
 * Where iOS's own swipes go back and forward a page in an installed web app: a touch that starts this close to either
 * edge is the app's alone (preventDefault, as it starts and as it moves), and a tap there is clicked by hand, since
 * preventing the touch prevents its click. As wide as the app's own edge, so that no swipe the app takes is the
 * system's too.
 */
const SYSTEM_EDGE = EDGE;
/** How far a finger may move and still tap. */
const TAP = 10;

/** What a swipe does on the page shown (PageScreen): where it is in the tree, and its outline's drawer, if it has one. */
export interface SwipePage {
  /** A page at the top of its space's tree, which has no page above it. */
  firstLevel: boolean;
  outline: { opened: boolean; open: () => void; close: () => void } | null;
}

let shown: SwipePage | null = null;

/** Tells the swipes about the page shown, while it's shown. */
export function useSwipePage(
  firstLevel: boolean,
  outline: { opened: boolean; open: () => void; close: () => void } | null,
): void {
  const opened = outline?.opened ?? false;
  const open = outline?.open;
  const close = outline?.close;
  useEffect(() => {
    const page: SwipePage = { firstLevel, outline: open && close ? { opened, open, close } : null };
    shown = page;
    return () => {
      if (shown === page) shown = null;
    };
  }, [firstLevel, opened, open, close]);
}

/**
 * Swipes on a touch screen, in place of the system's back and forward. From the left edge to the right: on a page
 * below the first level, back to the page before (as the system's swipe would), else, on a first-level page, the
 * home screen or any other, `onOpen`, as apps open their sidebar; to the left, while it's open, `onClose`. From the
 * right edge to the left: the page's outline, which a swipe to the right closes. Mostly sideways, or it's a scroll.
 * Nothing while `enabled` is false.
 */
export function useEdgeSwipe(enabled: boolean, opened: boolean, onOpen: () => void, onClose: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; left: boolean; right: boolean; taken: boolean } | null = null;
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !touch) {
        start = null;
        return;
      }
      const x = touch.clientX;
      const width = window.innerWidth;
      const taken = x <= SYSTEM_EDGE || x >= width - SYSTEM_EDGE;
      if (taken) event.preventDefault();
      start = { x, y: touch.clientY, left: x <= EDGE, right: x >= width - EDGE, taken };
    };
    // WebKit may still start its own swipe once the finger moves, unless that's prevented too.
    const onMove = (event: TouchEvent) => {
      if (start?.taken && event.cancelable) event.preventDefault();
    };
    const onCancel = () => {
      start = null;
    };
    const onEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!start || !touch) return;
      const from = start;
      start = null;
      const dx = touch.clientX - from.x;
      const dy = touch.clientY - from.y;
      if (from.taken && Math.abs(dx) < TAP && Math.abs(dy) < TAP) {
        const target = document.elementFromPoint(touch.clientX, touch.clientY);
        if (target instanceof HTMLElement) {
          target.focus();
          target.click();
        }
        return;
      }
      if (Math.abs(dx) <= DISTANCE || Math.abs(dx) <= 2 * Math.abs(dy)) return;
      const outline = shown?.outline;
      if (dx > 0) {
        if (outline?.opened) outline.close();
        else if (from.left && !opened) {
          if (shown && !shown.firstLevel && router.history.canGoBack()) router.history.back();
          else onOpen();
        }
      } else if (opened) onClose();
      else if (from.right && outline && !outline.opened) outline.open();
    };
    document.addEventListener("touchstart", onStart, { passive: false });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onCancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchcancel", onCancel);
      document.removeEventListener("touchend", onEnd);
    };
  }, [enabled, opened, onOpen, onClose]);
}
