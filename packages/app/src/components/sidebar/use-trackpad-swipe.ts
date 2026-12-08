import type { RefObject } from "react";
import type { View } from "react-native";
import type { SharedValue } from "react-native-reanimated";

export interface TrackpadSwipeInput {
  targetRef: RefObject<View | null>;
  enabled: boolean;
  offset: SharedValue<number>;
  width: SharedValue<number>;
  /** True while a committed swipe is still settling; wheel input is ignored then. */
  isSettling: () => boolean;
  /** Called once per swipe when the wheel goes quiet, with whether it reached the commit distance. */
  onRelease: (shouldCommit: boolean) => void;
}

/** Native has no trackpad wheel; touches go through the row's pan gesture. */
export function useTrackpadSwipe(_input: TrackpadSwipeInput): void {}
