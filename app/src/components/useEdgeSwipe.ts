import { useEffect } from "react";

/** How far from the left edge a swipe that opens starts, in pixels. */
const EDGE = 30;
/** How far a finger goes sideways before it counts as a swipe. */
const DISTANCE = 50;
/**
 * Where iOS's own swipe goes back a page in an installed web app: a touch that starts this close to the left edge is
 * the app's alone (preventDefault), and a tap there is clicked by hand, since preventing the touch prevents its click.
 */
const SYSTEM_EDGE = 20;
/** How far a finger may move and still tap. */
const TAP = 10;

/**
 * Swipes on a touch screen: one from the left edge to the right calls `onOpen`, as apps open their sidebar; one to the
 * left, while it's open, calls `onClose`. Mostly sideways, or it's a scroll. Nothing while `enabled` is false. iOS's
 * swipe back from the edge doesn't go along with it (SYSTEM_EDGE).
 */
export function useEdgeSwipe(enabled: boolean, opened: boolean, onOpen: () => void, onClose: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; edge: boolean; taken: boolean } | null = null;
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      const taken = event.touches.length === 1 && touch !== undefined && !opened && touch.clientX <= SYSTEM_EDGE;
      if (taken) event.preventDefault();
      start =
        event.touches.length === 1 && touch
          ? { x: touch.clientX, y: touch.clientY, edge: touch.clientX <= EDGE, taken }
          : null;
    };
    const onEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const sideways = Math.abs(dx) > DISTANCE && Math.abs(dx) > 2 * Math.abs(dy);
      if (start.taken && Math.abs(dx) < TAP && Math.abs(dy) < TAP) {
        const target = document.elementFromPoint(touch.clientX, touch.clientY);
        if (target instanceof HTMLElement) {
          target.focus();
          target.click();
        }
      }
      if (sideways && dx > 0 && start.edge && !opened) onOpen();
      else if (sideways && dx < 0 && opened) onClose();
      start = null;
    };
    document.addEventListener("touchstart", onStart, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchend", onEnd);
    };
  }, [enabled, opened, onOpen, onClose]);
}
