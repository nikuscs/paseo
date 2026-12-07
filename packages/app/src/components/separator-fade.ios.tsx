import MaskedView from "@react-native-masked-view/masked-view";
import { useId } from "react";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { StyleSheet } from "react-native-unistyles";
import { SEPARATOR_FADE_LENGTH, useSeparatorLines } from "@/components/separator-lines";
import type { SeparatorFadeProps } from "./separator-fade";

/**
 * iOS: with the separator lines off, the box becomes a masked view whose mask is opaque except for
 * a gradient band at each fading edge. The mask is a layer over the content, so the scroll view
 * underneath keeps its touches, gestures and size; it fills the box and follows its layout.
 */
export function SeparatorFade({ edges, style, children }: SeparatorFadeProps) {
  const separatorLines = useSeparatorLines();
  if (separatorLines) {
    return style === undefined ? children : <View style={style}>{children}</View>;
  }
  return (
    <MaskedView style={style ?? styles.fill} maskElement={edges === "both" ? BOTH : TOP}>
      {children}
    </MaskedView>
  );
}

function FadeBand({ toward }: { toward: "down" | "up" }) {
  // React ids hold characters an SVG fragment reference cannot.
  const id = `separator-fade-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <View style={styles.band}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient
            id={id}
            x1="0"
            y1={toward === "down" ? "0" : "1"}
            x2="0"
            y2={toward === "down" ? "1" : "0"}
          >
            <Stop offset="0" stopColor="#000000" stopOpacity={0} />
            <Stop offset="1" stopColor="#000000" stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  band: { height: SEPARATOR_FADE_LENGTH },
  solid: { flex: 1, backgroundColor: "#000000" },
});

const TOP = (
  <View style={styles.fill}>
    <FadeBand toward="down" />
    <View style={styles.solid} />
  </View>
);

const BOTH = (
  <View style={styles.fill}>
    <FadeBand toward="down" />
    <View style={styles.solid} />
    <FadeBand toward="up" />
  </View>
);
