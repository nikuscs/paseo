/** How far a row must travel before letting go settles it. */
export const SWIPE_COMMIT_DISTANCE = 64;
/** A shorter swipe still settles when it is flicked at least this fast (px/s). */
const SWIPE_FLICK_VELOCITY = 600;
const SWIPE_FLICK_MIN_DISTANCE = 28;

export function shouldCommitSwipe(distance: number, velocityX: number): boolean {
  "worklet";
  return (
    distance >= SWIPE_COMMIT_DISTANCE ||
    (distance >= SWIPE_FLICK_MIN_DISTANCE && velocityX >= SWIPE_FLICK_VELOCITY)
  );
}
