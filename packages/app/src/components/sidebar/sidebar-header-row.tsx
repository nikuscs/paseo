import {
  useCallback,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
  type Ref,
} from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  HEADER_INNER_HEIGHT,
  HEADER_INNER_HEIGHT_MOBILE,
  useIsCompactFormFactor,
} from "@/constants/layout";
import { DensityIcon } from "@/components/ui/density-icon";
import { SidebarFooterIconHighlight } from "@/components/sidebar/sidebar-footer-icon-highlight";
import { PressHighlight } from "@/components/ui/press-highlight";
import { PressRow } from "@/components/ui/press-row";
import { Shortcut } from "@/components/ui/shortcut";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSidebarRowDensity } from "@/components/sidebar/display-preferences/model";
import type { SidebarRowDensity } from "@/components/sidebar/display-preferences/row-density";
import { sidebarRowMetrics } from "@/components/sidebar/sidebar-row-metrics";
import {
  SIDEBAR_ITEM_HIT_SLOP,
  SIDEBAR_ONE_LINE_ROW_HEIGHT,
} from "@/components/sidebar/sidebar-metrics";
import { density, densityIconBox, type DensityIconSizes } from "@/styles/density";
import type { ShortcutKey } from "@/utils/format-shortcut";

type SidebarHeaderRowVariant = "header" | "compact" | "inline" | "icon";

export type SidebarRowIcon = ComponentType<{ size: number; color: string }>;

interface SidebarHeaderRowProps {
  icon: SidebarRowIcon | null;
  label: string;
  onPress: () => void;
  isActive?: boolean;
  testID?: string;
  nativeID?: string;
  accessibilityLabel?: string;
  /**
   * "header" (default): a sidebar-height row with its own bottom separator —
   * the lone header at the top of a sidebar (settings "Back to workspace").
   * "compact": a row with no separator, for entries that
   * sit in a header group whose wrapper owns the single divider. It follows the sidebar row
   * density, so the nav rows tighten with the workspace rows under them.
   * "inline": a full-width row with no inset, for a row inside a padded container such as the
   * sidebar footer.
   * "icon": a square icon button for the compact nav row, its label and shortcut in a tooltip.
   */
  variant?: SidebarHeaderRowVariant;
  /** Shown in the right slot while the row is hovered, when `trailing` is not set. */
  shortcutKeys?: ShortcutKey[][] | null;
  /**
   * The right slot. A sibling of the row's button, never inside it (web cannot nest buttons). A
   * press on the slot presses the row; a button inside it presses on its own.
   */
  trailing?: ReactNode;
  rowRef?: Ref<View>;
}

export function SidebarHeaderRow(props: SidebarHeaderRowProps) {
  if (props.variant === "icon") return <SidebarHeaderIconButton {...props} />;
  if (props.variant === "compact") return <SidebarDensityLabelRow {...props} />;
  return <SidebarHeaderLabelRow {...props} rowDensity="comfortable" />;
}

/** Only compact rows follow the sidebar row density, so the other variants never read settings. */
function SidebarDensityLabelRow(props: SidebarHeaderRowProps) {
  const rowDensity = useSidebarRowDensity();
  return <SidebarHeaderLabelRow {...props} rowDensity={rowDensity} />;
}

/**
 * The "icon" variant: a square button like the footer's icons, its label and shortcut in a
 * tooltip. The active item keeps the pressed highlight.
 */
function SidebarHeaderIconButton({
  icon,
  label,
  onPress,
  isActive = false,
  testID,
  nativeID,
  accessibilityLabel,
  shortcutKeys = null,
  rowRef,
}: SidebarHeaderRowProps) {
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <PressHighlight
          ref={rowRef}
          onPress={onPress}
          testID={testID}
          nativeID={nativeID}
          collapsable={false}
          accessible
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityState={isActive ? SELECTED_STATE : undefined}
          aria-selected={isActive}
          style={styles.iconButton}
        >
          {({ hovered, pressed }) => (
            <>
              <SidebarFooterIconHighlight visible={pressed || isActive} />
              {icon ? (
                <DensityIcon
                  icon={icon}
                  size="md"
                  color={hovered || isActive ? "foreground" : "foregroundMuted"}
                />
              ) : null}
            </>
          )}
        </PressHighlight>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="center" offset={8} testID={`${testID}-tooltip`}>
        <View style={styles.tooltipRow}>
          <Text style={styles.tooltipText}>{label}</Text>
          {shortcutKeys ? <Shortcut chord={shortcutKeys} /> : null}
        </View>
      </TooltipContent>
    </Tooltip>
  );
}

function SidebarHeaderLabelRow({
  icon,
  label,
  onPress,
  isActive = false,
  testID,
  nativeID,
  accessibilityLabel,
  variant = "header",
  shortcutKeys = null,
  trailing,
  rowRef,
  rowDensity,
}: SidebarHeaderRowProps & { rowDensity: SidebarRowDensity }) {
  const isCompact = useIsCompactFormFactor();
  const [isHovered, setIsHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setIsHovered(true), []);
  const handlePointerLeave = useCallback(() => setIsHovered(false), []);
  const isHighlighted = isHovered || isActive;
  const iconSize = ROW_ICON_SIZES[variant];

  let right = trailing ?? null;
  if (right === null && shortcutKeys && isHovered) {
    right = <Shortcut chord={shortcutKeys} />;
  }

  // Its own press target, so a press on passive content in the slot presses the row and a button
  // inside it presses on its own.
  const actionSlot = useMemo(
    () =>
      right === null ? null : (
        <PressHighlight
          onPress={onPress}
          accessible={false}
          focusable={false}
          style={styles.trailing}
          highlightStyle={styles.rowPressed}
        >
          {right}
        </PressHighlight>
      ),
    [right, onPress],
  );

  return (
    <View ref={rowRef} collapsable={false} style={getContainerStyle(variant, isCompact)}>
      <PressRow
        style={[styles.row, isHighlighted && styles.rowHighlighted]}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onPress={onPress}
        hitSlop={SIDEBAR_ITEM_HIT_SLOP}
        pressTestID={testID}
        nativeID={nativeID}
        accessible
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={isActive ? SELECTED_STATE : undefined}
        aria-selected={isActive}
        pressTargetStyle={styles.pressTarget}
        highlightStyle={styles.rowPressed}
        contentStyle={getButtonStyle(variant, rowDensity)}
        actions={actionSlot}
      >
        <SidebarRowLabel
          icon={icon}
          label={label}
          iconSize={iconSize}
          isHighlighted={isHighlighted}
        />
      </PressRow>
    </View>
  );
}

/**
 * A sidebar row's icon and label, muted until the row is highlighted. A row with its own button
 * lays them out in a row with a `theme.spacing[2]` gap.
 */
export function SidebarRowLabel({
  icon,
  label,
  iconSize = "sm",
  isHighlighted,
}: {
  icon: SidebarRowIcon | null;
  label: string;
  iconSize?: DensityIconSizes;
  isHighlighted: boolean;
}) {
  return (
    <>
      {icon ? (
        <DensityIcon
          icon={icon}
          size={iconSize}
          color={isHighlighted ? "foreground" : "foregroundMuted"}
        />
      ) : (
        <View style={styles.iconSpacer(iconSize)} />
      )}
      <Text style={[styles.label, isHighlighted && styles.labelHighlighted]}>{label}</Text>
    </>
  );
}

const SELECTED_STATE = { selected: true } as const;

/**
 * Touch-sized, header and inline rows take `md`, so the icon fills the avatar rail and the label
 * starts on the titles' rail. The fork's compact nav rows keep their `sm` glyph (14pt on pointer),
 * as before the upstream merge; their compact row's height and rail alignment are sized for it.
 */
const ROW_ICON_SIZES: Record<SidebarHeaderRowVariant, DensityIconSizes> = {
  header: "md",
  compact: "sm",
  inline: { touch: "md", pointer: "sm" },
  // The "icon" variant draws its own `md` glyph; the label row never renders it.
  icon: "md",
};

const styles = StyleSheet.create((theme) => ({
  container: {
    paddingHorizontal: theme.spacing[2],
    justifyContent: "center",
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    userSelect: "none",
  },
  containerHeightCompact: {
    height: HEADER_INNER_HEIGHT_MOBILE,
  },
  containerHeightWide: {
    height: HEADER_INNER_HEIGHT,
  },
  containerCompact: {
    paddingHorizontal: theme.spacing[2],
    justifyContent: "center",
    userSelect: "none",
  },
  containerInline: {
    width: "100%",
    justifyContent: "center",
    userSelect: "none",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: theme.borderRadius.lg,
  },
  rowHighlighted: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
  // The workspace rows' pressed fill.
  rowPressed: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
  },
  // The press target follows the row's corners, so the fill and the Android ripple do too.
  pressTarget: {
    borderRadius: theme.borderRadius.lg,
  },
  button: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    // A sidebar list's one-line row, and the row's height. Shorter than the header strip, so the
    // hover highlight clears the strip's bottom separator.
    minHeight: SIDEBAR_ONE_LINE_ROW_HEIGHT,
    paddingVertical: theme.spacing[1],
    // Match the project rows' inner padding so the icons align on one vertical
    // edge with the list below.
    paddingHorizontal: theme.spacing[2],
  },
  // The workspace rows' height and padding at that density. Their gutter stays theirs: these rows
  // sit flush in their group at every density.
  buttonDensity: (rowDensity: SidebarRowDensity) => {
    const { minHeight, paddingVertical } = sidebarRowMetrics(theme, rowDensity).row;
    return { minHeight, paddingVertical };
  },
  iconSpacer: (size: DensityIconSizes) => ({
    width: densityIconBox(size),
    height: densityIconBox(size),
  }),
  label: {
    flexShrink: 1,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
    color: theme.colors.foregroundMuted,
  },
  labelHighlighted: {
    color: theme.colors.foreground,
  },
  iconButton: {
    width: density.iconButton,
    height: density.iconButton,
    alignItems: "center",
    justifyContent: "center",
  },
  tooltipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  tooltipText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.popoverForeground,
  },
  trailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingRight: theme.spacing[2],
  },
}));

function getContainerStyle(variant: SidebarHeaderRowVariant, isCompact: boolean) {
  switch (variant) {
    case "header":
      return [
        styles.container,
        isCompact ? styles.containerHeightCompact : styles.containerHeightWide,
      ];
    case "compact":
      return styles.containerCompact;
    case "inline":
    case "icon":
      return styles.containerInline;
  }
}

function getButtonStyle(variant: SidebarHeaderRowVariant, rowDensity: SidebarRowDensity) {
  // Comfortable lays nothing over the row, so it keeps the base box as is.
  if (variant !== "compact" || rowDensity === "comfortable") return styles.button;
  return [styles.button, styles.buttonDensity(rowDensity)];
}
