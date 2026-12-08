import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet as RNStyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector, PointerType } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { scheduleOnRN } from "react-native-worklets";
import Archive from "lucide-react-native/icons/archive";
import { densityIconProps } from "@/styles/density";
import { useTrackpadSwipe } from "./use-trackpad-swipe";
import { SWIPE_COMMIT_DISTANCE, shouldCommitSwipe } from "./swipe-to-settle-model";

const SLIDE_OUT_MS = 180;
const SPRING_BACK_MS = 160;
const ARM_FADE_MS = 120;
/** A settle the list did not act on (the row is still here) gets its row back. */
const RESTORE_AFTER_MS = 1500;
/** Before the row has been measured, it still slides this far off. */
const FALLBACK_SLIDE_DISTANCE = 320;
/**
 * A touch or mouse button that lets go of a swipe can still reach the row as a press. Presses
 * this soon after a swipe ends are ignored.
 */
const PRESS_AFTER_SWIPE_MS = 300;

const ThemedArchive = withUnistyles(Archive);
const mutedIconProps = densityIconProps("sm", (theme) => ({ color: theme.colors.foregroundMuted }));
const armedIconProps = densityIconProps("sm", (theme) => ({ color: theme.colors.foreground }));

interface SwipePressGuard {
  /** Whether the row was just swiped, so its press should be ignored. */
  isSwiping: () => boolean;
  /**
   * The row opens on release, not on mouse-down: a mouse press on a swipeable row may be the
   * start of a swipe, and opening the workspace first would leave the swipe settling the open one.
   */
  defersPressDown: boolean;
}

const SwipePressGuardContext = createContext<SwipePressGuard>({
  isSwiping: () => false,
  defersPressDown: false,
});

/** Whether the row was just swiped, so its press should be ignored. False outside a swipe row. */
export function useIsSwipingRow(): () => boolean {
  return useContext(SwipePressGuardContext).isSwiping;
}

/** Whether the row must open on release because a mouse press on it may start a swipe. */
export function useSwipeDefersPressDown(): boolean {
  return useContext(SwipePressGuardContext).defersPressDown;
}

/**
 * Swipe a row right to settle its workspace, by touch, mouse drag or a two-finger trackpad swipe. The row
 * slides over the sidebar's own background: no colored panel, just a muted archive mark and
 * "Settle" uncovered in the gap, at full contrast once letting go will act. Letting go there
 * slides the row off and runs `onSettle`; anywhere else it springs back. Right only, because a
 * left swipe closes the compact sidebar. A swipeable row opens on release rather than on
 * mouse-down, so a mouse drag can become a swipe before the row opens.
 */
export function SwipeToSettle({
  enabled,
  onSettle,
  children,
}: {
  enabled: boolean;
  /** Resolves to whether the workspace was settled; false springs the row back. */
  onSettle: () => Promise<boolean>;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const offset = useSharedValue(0);
  const width = useSharedValue(0);
  const armed = useSharedValue(0);
  // Written on the gesture's thread, so the press that follows can read it straight away.
  const swiping = useSharedValue(false);
  const swipeEndedAt = useSharedValue(0);
  // From commit until the settle resolves, new input is ignored: momentum or a second swipe
  // would otherwise stop the slide-out or settle twice.
  const settling = useRef(false);
  const containerRef = useRef<View>(null);
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;

  const springBack = useCallback(() => {
    settling.current = false;
    offset.value = withTiming(0, { duration: SPRING_BACK_MS });
  }, [offset]);

  const settle = useCallback(async () => {
    const settled = await onSettleRef.current().catch(() => false);
    if (!settled) {
      springBack();
      return;
    }
    if (restoreTimer.current) clearTimeout(restoreTimer.current);
    restoreTimer.current = setTimeout(springBack, RESTORE_AFTER_MS);
  }, [springBack]);

  const commit = useCallback(() => {
    if (settling.current) return;
    settling.current = true;
    const distance = width.value || FALLBACK_SLIDE_DISTANCE;
    offset.value = withTiming(distance, { duration: SLIDE_OUT_MS }, (finished) => {
      if (finished) scheduleOnRN(settle);
    });
  }, [offset, settle, width]);

  const release = useCallback(
    (shouldCommit: boolean) => (shouldCommit ? commit() : springBack()),
    [commit, springBack],
  );
  const isSettling = useCallback(() => settling.current, []);

  useEffect(
    () => () => {
      if (restoreTimer.current) clearTimeout(restoreTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (!enabled) offset.value = 0;
  }, [enabled, offset]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        .activeOffsetX(12)
        .failOffsetX(-12)
        .failOffsetY([-12, 12])
        .onTouchesDown((event, stateManager) => {
          const pointer = event.pointerType;
          if (pointer !== PointerType.TOUCH && pointer !== PointerType.MOUSE) stateManager.fail();
        })
        .onStart(() => {
          swiping.value = true;
        })
        .onUpdate((event) => {
          offset.value = Math.min(Math.max(event.translationX, 0), width.value || Infinity);
        })
        .onEnd((event) => {
          scheduleOnRN(release, shouldCommitSwipe(offset.value, event.velocityX));
        })
        .onFinalize(() => {
          if (!swiping.value) return;
          swiping.value = false;
          swipeEndedAt.value = Date.now();
        }),
    [enabled, offset, release, swipeEndedAt, swiping, width],
  );

  useTrackpadSwipe({
    targetRef: containerRef,
    enabled,
    offset,
    width,
    isSettling,
    onRelease: release,
  });

  const isSwipingRow = useCallback(
    () => swiping.value || Date.now() - swipeEndedAt.value < PRESS_AFTER_SWIPE_MS,
    [swipeEndedAt, swiping],
  );
  const pressGuard = useMemo(
    () => ({ isSwiping: isSwipingRow, defersPressDown: enabled }),
    [enabled, isSwipingRow],
  );

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      // A hidden retained sidebar reports 0; keep the last real width.
      const next = event.nativeEvent.layout.width;
      if (next > 0) width.value = next;
    },
    [width],
  );

  // Animate only when the swipe crosses the commit distance, not on every frame of it.
  useAnimatedReaction(
    () => offset.value >= SWIPE_COMMIT_DISTANCE,
    (isArmed, wasArmed) => {
      if (isArmed !== wasArmed) {
        armed.value = withTiming(isArmed ? 1 : 0, { duration: ARM_FADE_MS });
      }
    },
  );
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));
  // The gap is exactly as wide as the swipe, so nothing shows through the row before it moves.
  const revealStyle = useAnimatedStyle(() => ({
    width: offset.value,
    opacity: interpolate(offset.value, [6, 36], [0, 1], Extrapolation.CLAMP),
  }));
  const mutedStyle = useAnimatedStyle(() => ({ opacity: 1 - armed.value }));
  const armedStyle = useAnimatedStyle(() => ({ opacity: armed.value }));
  const label = t("sidebar.workspace.actions.settle");

  // Animated nodes take only plain React Native styles: a theme change would otherwise race
  // Unistyles and Reanimated on the same native node (docs/unistyles.md).
  return (
    <View ref={containerRef} style={styles.container} onLayout={handleLayout}>
      <Animated.View style={[layout.reveal, revealStyle]} pointerEvents="none">
        <View style={styles.revealContent}>
          <View style={styles.revealMark}>
            <Animated.View style={[layout.layer, mutedStyle]}>
              <ThemedArchive uniProps={mutedIconProps} />
              <Text style={styles.label}>{label}</Text>
            </Animated.View>
            <Animated.View style={[layout.layer, layout.overlay, armedStyle]}>
              <ThemedArchive uniProps={armedIconProps} />
              <Text style={[styles.label, styles.labelArmed]}>{label}</Text>
            </Animated.View>
          </View>
        </View>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>
          <SwipePressGuardContext.Provider value={pressGuard}>
            {children}
          </SwipePressGuardContext.Provider>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const layout = RNStyleSheet.create({
  reveal: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    overflow: "hidden",
  },
  layer: {
    flexDirection: "row",
    alignItems: "center",
  },
  overlay: {
    position: "absolute",
    left: 0,
    top: 0,
  },
});

const styles = StyleSheet.create((theme) => ({
  container: {
    position: "relative",
  },
  // A fixed-width strip that the reveal clips from the left, so "Settle" is uncovered rather
  // than squeezed and ellipsized while the gap grows.
  revealContent: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 160,
    justifyContent: "center",
    paddingLeft: theme.spacing[3],
  },
  revealMark: {
    alignSelf: "flex-start",
  },
  label: {
    marginLeft: theme.spacing[1.5],
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  labelArmed: {
    color: theme.colors.foreground,
  },
}));
