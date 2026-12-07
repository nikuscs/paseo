import { forwardRef, useCallback, useMemo } from "react";
import { Text, View, type PressableStateCallbackType } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { ICON_SIZE } from "@/styles/theme";

import {
  FLOATING_ACTION_BUTTON_SIZE,
  FLOATING_ACTION_BUTTON_INSET,
} from "./floating-action-layout";
export {
  FLOATING_ACTION_BUTTON_CLEARANCE,
  floatingActionsClearance,
} from "./floating-action-layout";

export interface FloatingActionButtonProps {
  icon: LucideIcon;
  /** Names the action for assistive technology. */
  accessibilityLabel: string;
  onPress: () => void;
  label?: string;
  disabled?: boolean;
  bottomInset?: number;
  testID?: string;
}

/**
 * Pins an action to the bottom-right of its nearest positioned ancestor.
 * The surface reserves scroll clearance and uses bottomInset to separate stacked actions.
 */
export const FloatingActionButton = forwardRef<View, FloatingActionButtonProps>(
  function FloatingActionButton(
    { icon: Icon, accessibilityLabel, onPress, label, disabled = false, bottomInset = 0, testID },
    ref,
  ) {
    const accessibilityState = useMemo(() => ({ disabled }), [disabled]);
    const buttonStyle = useCallback(
      ({ pressed }: PressableStateCallbackType) => [
        styles.button,
        label && styles.labeled,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ],
      [disabled, label],
    );
    const anchorStyle = useMemo(
      () => [styles.anchor, { bottom: FLOATING_ACTION_BUTTON_INSET + bottomInset }],
      [bottomInset],
    );
    return (
      // The dimmed disabled button floats over content, so it dims against its own surface
      // and the content below never shows through it.
      <View pointerEvents="box-none" style={anchorStyle}>
        <PressHighlight
          ref={ref}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={accessibilityState}
          disabled={disabled}
          onPress={onPress}
          style={buttonStyle}
          testID={testID}
        >
          <Icon size={ICON_SIZE.lg} color={styles.glyph.color} />
          {label ? <Text style={styles.label}>{label}</Text> : null}
        </PressHighlight>
      </View>
    );
  },
);

const styles = StyleSheet.create((theme) => ({
  anchor: {
    position: "absolute",
    right: FLOATING_ACTION_BUTTON_INSET,
    bottom: FLOATING_ACTION_BUTTON_INSET,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface0,
  },
  button: {
    width: FLOATING_ACTION_BUTTON_SIZE,
    height: FLOATING_ACTION_BUTTON_SIZE,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface3,
    ...theme.shadow.md,
  },
  labeled: {
    width: "auto",
    minWidth: FLOATING_ACTION_BUTTON_SIZE,
    paddingHorizontal: theme.spacing[4],
    flexDirection: "row",
    gap: theme.spacing[2],
  },
  label: { color: theme.colors.foreground, fontSize: theme.fontSize.base },
  disabled: { opacity: theme.opacity[50] },
  pressed: {
    backgroundColor: theme.colors.surface2,
  },
  glyph: {
    color: theme.colors.foreground,
  },
}));
