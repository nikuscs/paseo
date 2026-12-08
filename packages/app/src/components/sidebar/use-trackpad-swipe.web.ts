import { useEffect, useRef } from "react";
import { SWIPE_COMMIT_DISTANCE } from "./swipe-to-settle-model";
import type { TrackpadSwipeInput } from "./use-trackpad-swipe";

export type { TrackpadSwipeInput } from "./use-trackpad-swipe";

/** The wheel goes quiet this long after the fingers lift, momentum included. */
const SWIPE_END_IDLE_MS = 140;

/**
 * A two-finger swipe right on a trackpad arrives as horizontal wheel events, not pointer moves, so
 * the row's pan never sees it. This drives the same offset from the wheel: a swipe starts on a
 * horizontal, rightward event, follows horizontal deltas, and ends when the wheel goes quiet or a
 * vertical scroll takes over with the row back home. Vertical scrolling stays with the list, and
 * momentum that arrives while a committed swipe settles is ignored.
 */
export function useTrackpadSwipe({
  targetRef,
  enabled,
  offset,
  width,
  isSettling,
  onRelease,
}: TrackpadSwipeInput): void {
  const live = useRef({ isSettling, onRelease });
  live.current = { isSettling, onRelease };

  useEffect(() => {
    const element = targetRef.current;
    if (!enabled || !(element instanceof HTMLElement)) return;
    let swiping = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const end = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = null;
      if (!swiping) return;
      swiping = false;
      live.current.onRelease(offset.value >= SWIPE_COMMIT_DISTANCE);
    };

    const handleWheel = (event: WheelEvent) => {
      if (live.current.isSettling()) return;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (!swiping) {
        if (!horizontal || event.deltaX >= 0) return;
        swiping = true;
      } else if (!horizontal) {
        // A vertical scroll with the row back home is a scroll, not the rest of the swipe.
        if (offset.value === 0) {
          swiping = false;
          return;
        }
      }
      event.preventDefault();
      if (horizontal) {
        const limit = width.value || Number.POSITIVE_INFINITY;
        offset.value = Math.min(Math.max(offset.value - event.deltaX, 0), limit);
      }
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(end, SWIPE_END_IDLE_MS);
    };

    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", handleWheel);
      if (idleTimer) clearTimeout(idleTimer);
    };
  }, [enabled, offset, targetRef, width]);
}
