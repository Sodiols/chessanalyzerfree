import { useEffect } from "react";

/** Pixels before a held piece starts to move, so a slightly shaky tap is still a tap. */
export const DRAG_DISTANCE = 6;

/**
 * The drag library does not claim the very touch movement that starts a drag. Chrome then reads a quick release as a flick, and
 * the next tap anywhere on the page only "stops" that flick: no click. Pieces never scroll the page, so nothing is lost by
 * claiming it here.
 */
export function useDragTouch() {
  useEffect(() => {
    let start: Touch | null = null;
    const down = (e: TouchEvent) => {
      start = e.touches.length === 1 && (e.target as Element).closest("[data-piece]") ? e.touches[0] : null;
    };
    const move = (e: TouchEvent) => {
      const now = e.touches[0];
      if (start && e.cancelable && Math.hypot(now.clientX - start.clientX, now.clientY - start.clientY) > DRAG_DISTANCE) e.preventDefault();
    };
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    return () => {
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchmove", move);
    };
  }, []);
}
