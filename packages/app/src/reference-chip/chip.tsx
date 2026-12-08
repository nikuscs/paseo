import {
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import { isWeb } from "@/constants/platform";
import { useStableEvent } from "@/hooks/use-stable-event";
import { ICON_SIZE, proseLineHeight, type Theme } from "@/styles/theme";
import { useDecoratedBadge } from "@/plugins/mentions";
import { chipAccent } from "./accent";
import { chipActionTarget } from "./actions";
import { useOpenChipMenu } from "./chip-menu";
import { ReferenceChipIcon } from "./icon";

/*
 * An inline reference (file, skill, command, model, agent, profile, project, workspace) as the
 * composer and sent messages show it: its icon, then its name in the colour of its kind. Web
 * renders it inside the Tiptap editor; native snapshots it into an image the rich text input
 * lays out inline, so both platforms draw the same chip from this one component.
 */

const CHIP_LONG_PRESS_DELAY_MS = 400;

/** The composer's line height; the chip is 2px shorter so it sits inside a line. */
export function composerLineHeight(theme: Theme): number {
  return proseLineHeight(theme);
}

export function ReferenceChip({
  badge: sourceBadge,
  style,
}: {
  badge: ComposerBadgeSpec;
  style?: StyleProp<ViewStyle>;
}) {
  const badge = useDecoratedBadge(sourceBadge);
  const openChipMenu = useOpenChipMenu();
  const handleContextMenu = useStableEvent((event: unknown) => {
    if (!openChipMenu || typeof event !== "object" || event === null) return;
    const pageX = Reflect.get(event, "pageX");
    const pageY = Reflect.get(event, "pageY");
    if (typeof pageX !== "number" || typeof pageY !== "number") return;
    if (!openChipMenu(badge, { x: pageX, y: pageY })) return;
    const preventDefault = Reflect.get(event, "preventDefault");
    const stopPropagation = Reflect.get(event, "stopPropagation");
    if (typeof preventDefault === "function") preventDefault.call(event);
    if (typeof stopPropagation === "function") stopPropagation.call(event);
  });
  const handleLongPress = useStableEvent((event: GestureResponderEvent) => {
    openChipMenu?.(badge, { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
  });

  const content = (
    <>
      <View style={styles.icon}>
        <ReferenceChipIcon badge={badge} size={ICON_SIZE.sm} />
      </View>
      <Text
        style={styles.label(badge.kind, badge.provider)}
        numberOfLines={1}
        allowFontScaling={false}
      >
        {badge.label}
      </Text>
    </>
  );

  if (!isWeb && openChipMenu && chipActionTarget(badge) !== null) {
    return (
      <PressHighlight
        collapsable={false}
        delayLongPress={CHIP_LONG_PRESS_DELAY_MS}
        onLongPress={handleLongPress}
        style={[styles.chip, style]}
        testID={`composer-badge-${badge.kind}`}
        accessibilityLabel={badge.label}
      >
        {content}
      </PressHighlight>
    );
  }

  const webContextMenuProps =
    isWeb && openChipMenu ? ({ onContextMenu: handleContextMenu } as object) : undefined;

  return (
    <View
      {...webContextMenuProps}
      collapsable={false}
      style={[styles.chip, style]}
      testID={`composer-badge-${badge.kind}`}
      accessibilityLabel={badge.label}
    >
      {content}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: theme.spacing[1],
    height: composerLineHeight(theme) - 2,
    paddingHorizontal: theme.spacing[0.5],
    borderRadius: theme.borderRadius.md,
  },
  icon: {
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  label: (kind: ComposerBadgeSpec["kind"], provider: string | undefined) => ({
    flexShrink: 1,
    // About 24 characters, then an ellipsis.
    maxWidth: theme.fontSize.content * 13,
    color: chipAccent(theme.colors, { kind, provider }),
    fontFamily: theme.fontFamily.ui,
    // The words around it are the composer's text, so the chip reads at their size.
    fontSize: theme.fontSize.content,
    fontWeight: theme.fontWeight.medium,
    lineHeight: theme.fontSize.content + 2,
  }),
}));
