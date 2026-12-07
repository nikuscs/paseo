import { StyleSheet } from "react-native-unistyles";
import { useAppSettings } from "@/hooks/use-settings";

/**
 * Whether the app's frame draws its separator lines: under the headers and tab rows, between panes,
 * between the sidebar's sections, and between the explorer's bars (Settings > Appearance). Cards,
 * inputs, menus and the composer keep their borders either way.
 */
export function useSeparatorLines(): boolean {
  const {
    settings: { separatorLines },
  } = useAppSettings();
  return separatorLines;
}

// Long enough to read as a soft edge, short enough to keep the first row legible.
const FADE = 16;
/** CSS masks for a scroll box that fades out at its top, or at its top and bottom. */
export const SEPARATOR_FADE_MASKS = {
  top: `linear-gradient(to bottom, transparent 0, #000 ${FADE}px)`,
  both: `linear-gradient(to bottom, transparent 0, #000 ${FADE}px, #000 calc(100% - ${FADE}px), transparent 100%)`,
};
const { top: fadeTop, both: fadeBoth } = SEPARATOR_FADE_MASKS;

/**
 * What a frame applies with the lines off. A hidden line keeps its width in a transparent colour,
 * so nothing moves when the setting changes. Scrolling content that used to meet a line fades out
 * at that edge instead: a mask on the scroll box, so it works over any background, including the
 * sidebar's image. Native has no CSS mask and keeps a plain edge.
 */
export const hiddenSeparatorStyles = StyleSheet.create({
  top: { borderTopColor: "transparent" },
  bottom: { borderBottomColor: "transparent" },
  right: { borderRightColor: "transparent" },
  fadeTop: { _web: { maskImage: fadeTop, WebkitMaskImage: fadeTop } },
  fadeBoth: { _web: { maskImage: fadeBoth, WebkitMaskImage: fadeBoth } },
});
