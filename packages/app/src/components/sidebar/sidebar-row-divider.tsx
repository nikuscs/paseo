import type { ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useAppSettings } from "@/hooks/use-settings";
import { densityIconSize } from "@/styles/density";
import { useSidebarRowDensity } from "@/components/sidebar/display-preferences/model";
import type { SidebarRowDensity } from "@/components/sidebar/display-preferences/row-density";
import { sidebarRowMetrics } from "@/components/sidebar/sidebar-row-metrics";

/**
 * A workspace row with the soft divider above it, when the user turned row dividers on and the
 * row follows another in its list. The line starts under the title, as an iOS list insets its
 * separators, fades out at both ends, and sits in the gap between the two rows so it never
 * touches a hover or selected fill. It is drawn outside the row, so it stays put while the row's
 * own content moves.
 */
export function SidebarDividedRow({
  follows,
  indented = false,
  children,
}: {
  /** The row comes after another row of the same list. Never true for a dragged row. */
  follows: boolean;
  /** The row sits on a status group's label rail, a step in from a project's rows. */
  indented?: boolean;
  children: ReactNode;
}) {
  const {
    settings: { sidebarRowDividers },
  } = useAppSettings();
  const rowDensity = useSidebarRowDensity();
  if (!sidebarRowDividers) return children;
  return (
    <View>
      {follows ? (
        <View
          pointerEvents="none"
          accessibilityRole="none"
          style={[styles.divider, styles.dividerDensity(rowDensity, indented)]}
          testID="sidebar-row-divider"
        />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create((theme, rt) => {
  const fade = `linear-gradient(to right, transparent 0%, ${theme.colors.border} 25%, ${theme.colors.border} 75%, transparent 100%)`;
  // The gap is the 2pt every row keeps under it at every density.
  const gap = theme.spacing[0.5];
  return {
    divider: {
      position: "absolute",
      top: -(gap + 1) / 2,
      right: theme.spacing[3],
      height: 1,
      opacity: 0.22,
      // React Native's own gradient on iOS and Android; a CSS gradient on web.
      experimental_backgroundImage: fade,
      _web: { backgroundImage: fade },
    },
    // The row's left padding (one step more under a status header, kept in step with
    // `rowIndented` in sidebar-workspace-row-content.tsx), its leading icon box and the gap
    // before its title.
    dividerDensity: (rowDensity: SidebarRowDensity, indented: boolean) => ({
      left:
        theme.spacing[2] +
        (indented ? theme.spacing[2] : 0) +
        densityIconSize(rt, "md") +
        sidebarRowMetrics(theme, rowDensity).leadingGap,
    }),
  };
});
