import { useCallback, useState, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useSidebarRowDensity } from "@/components/sidebar/display-preferences/model";
import type { SidebarRowDensity } from "@/components/sidebar/display-preferences/row-density";
import { sidebarRowMetrics } from "@/components/sidebar/sidebar-row-metrics";
import { densityIconSize } from "@/styles/density";

/** The radius of the bend where the trunk turns into a row. */
const BEND_RADIUS = 4;
/** Half the title line: the bend lands on the middle of the row's first line. */
const TITLE_LINE_MIDDLE = 10;

/**
 * One row of a group drawn as a tree: a faint trunk runs down from the group header's icon and
 * bends into each row, like branches forking off it, ending just short of the row's status dot.
 * The row sits a step in from its header so the trunk has a gutter of its own. While the row is
 * hovered, selected or dragged, its bend draws back to the row's edge, so no line crosses the
 * row's background and the theme's hover color stays as it is.
 *
 * The lines are solid children of one faded layer, so where the trunk and a bend overlap they
 * paint once, whatever alpha the theme's colors carry.
 */
export function SidebarTreeBranch({
  first,
  last,
  highlighted,
  children,
}: {
  /** The trunk reaches up to the header. */
  first: boolean;
  /** The trunk ends in this row's bend instead of running on to the next row. */
  last: boolean;
  /** The row's background is showing for a reason other than hover: selected or dragged. */
  highlighted: boolean;
  children: ReactNode;
}) {
  const rowDensity = useSidebarRowDensity();
  // Tracked on a plain View around the row alone, so the gutter never counts (docs/hover.md).
  const [hovered, setHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setHovered(true), []);
  const handlePointerLeave = useCallback(() => setHovered(false), []);
  return (
    <View style={styles.branch}>
      <View
        style={styles.row}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        {children}
      </View>
      <View pointerEvents="none" style={styles.lines} accessibilityRole="none">
        <View
          style={[
            styles.trunk,
            first && styles.trunkFirst(rowDensity),
            last && styles.trunkEnd(rowDensity, first),
          ]}
        />
        <View style={[styles.bend(rowDensity), (hovered || highlighted) && styles.bendRetracted]} />
      </View>
    </View>
  );
}

/** A row under a tree group that takes the branch indent without a bend, such as Show more. */
export function SidebarTreeGutter({ children }: { children: ReactNode }) {
  return <View style={styles.branch}>{children}</View>;
}

const styles = StyleSheet.create((theme, rt) => {
  // The trunk sits under the middle of the header's icon, which starts after the row padding.
  const trunkX = theme.spacing[2] + densityIconSize(rt, "md") / 2;
  // The row starts where the bend levels out.
  const indent = trunkX + BEND_RADIUS;
  // The row's own left padding puts its status slot here; the bend stops a hair before it.
  const bendEnd = indent + theme.spacing[2] + 1;
  const trunkReach = (rowDensity: SidebarRowDensity) =>
    sidebarRowMetrics(theme, rowDensity).paddingVertical;
  const bendTop = (rowDensity: SidebarRowDensity) =>
    sidebarRowMetrics(theme, rowDensity).paddingVertical + TITLE_LINE_MIDDLE - BEND_RADIUS;
  return {
    branch: {
      position: "relative",
      paddingLeft: indent,
    },
    row: {
      position: "relative",
    },
    lines: {
      position: "absolute",
      top: 0,
      bottom: 0,
      left: 0,
      width: bendEnd,
      opacity: 0.1,
    },
    trunk: {
      position: "absolute",
      left: trunkX - 0.5,
      width: 1,
      top: 0,
      bottom: 0,
      backgroundColor: theme.colors.foreground,
    },
    // The first trunk reaches up into the header row's padding, so it starts just under the
    // header's icon at every density.
    trunkFirst: (rowDensity: SidebarRowDensity) => ({
      top: -trunkReach(rowDensity),
    }),
    trunkEnd: (rowDensity: SidebarRowDensity, first: boolean) => ({
      bottom: undefined,
      height: bendTop(rowDensity) + 1 + (first ? trunkReach(rowDensity) : 0),
    }),
    bend: (rowDensity: SidebarRowDensity) => ({
      position: "absolute",
      left: trunkX - 0.5,
      top: bendTop(rowDensity),
      width: bendEnd - trunkX + 0.5,
      height: BEND_RADIUS + 0.5,
      borderLeftWidth: 1,
      borderBottomWidth: 1,
      borderBottomLeftRadius: BEND_RADIUS,
      borderColor: theme.colors.foreground,
      _web: { transition: "width 120ms ease-out" },
    }),
    bendRetracted: {
      width: indent - trunkX + 0.5,
    },
  };
});
