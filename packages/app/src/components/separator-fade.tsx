import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

export interface SeparatorFadeProps {
  /** Which edges of the scroll box fade out while the separator lines are off. */
  edges: "top" | "both";
  /**
   * The container the fade replaces. Without one, the children render as they are and only the
   * fading path adds a box around them.
   */
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * Fades scrolling content where it used to meet a separator line, on iOS (`separator-fade.ios.tsx`).
 * Web masks the scroll box through `hiddenSeparatorStyles`; Android keeps a plain edge, because
 * masked-view draws its subtree into an offscreen bitmap there on every frame of a scroll.
 */
export function SeparatorFade({ style, children }: SeparatorFadeProps) {
  return style === undefined ? children : <View style={style}>{children}</View>;
}
