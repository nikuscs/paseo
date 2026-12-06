import File from "lucide-react-native/icons/file";
import Folder from "lucide-react-native/icons/folder";
import Sparkles from "lucide-react-native/icons/sparkles";
import SquareSlash from "lucide-react-native/icons/square-slash";
import { forwardRef } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { AgentProfileGlyph } from "@/agent-profiles";
import { ForegroundProviderIcon, MentionProjectIcon } from "@/composer/mention-ui";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { mixHexColors } from "@/utils/color";

/**
 * The inline badge a composer tag shows. Web renders it inside the Tiptap editor; native
 * snapshots it into an image the rich text input lays out inline, so both platforms draw the
 * same pill from this one component.
 */

/** The composer's line height; the badge is 2px shorter so it sits inside a line. */
export function composerLineHeight(theme: Theme): number {
  return Math.round(theme.fontSize.content * 1.4);
}

const ThemedSparkles = withUnistyles(Sparkles, (theme: Theme) => ({
  color: theme.colors.accentBright,
  size: theme.iconSize.xs,
}));

const ThemedCommand = withUnistyles(SquareSlash, (theme: Theme) => ({
  color: theme.colors.accentBright,
  size: theme.iconSize.xs,
}));

const ThemedFile = withUnistyles(File, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
  size: theme.iconSize.xs,
}));

const ThemedFolder = withUnistyles(Folder, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
  size: theme.iconSize.xs,
}));

const ThemedProfileGlyph = withUnistyles(AgentProfileGlyph, (theme: Theme) => ({
  size: theme.iconSize.xs,
}));

function BadgeIcon({ badge }: { badge: ComposerBadgeSpec }) {
  const { kind, provider, serverId, projectRootPath, label } = badge;
  if ((kind === "project" || kind === "workspace") && projectRootPath && serverId) {
    return (
      <MentionProjectIcon
        serverId={serverId}
        rootPath={projectRootPath}
        name={label}
        size={ICON_SIZE.xs}
      />
    );
  }
  if ((kind === "model" || kind === "agent") && provider) {
    return <ForegroundProviderIcon provider={provider} serverId={serverId} size={ICON_SIZE.xs} />;
  }
  if (kind === "profile") {
    return (
      <ThemedProfileGlyph
        icon={badge.profileIcon}
        color={badge.profileColor}
        provider={provider}
        serverId={serverId}
      />
    );
  }
  if (kind === "skill") return <ThemedSparkles />;
  if (kind === "command") return <ThemedCommand />;
  if (kind === "directory") return <ThemedFolder />;
  return <ThemedFile />;
}

export const ComposerBadgePill = forwardRef<View, { badge: ComposerBadgeSpec }>(
  function ComposerBadgePill({ badge }, ref) {
    const isCommand = badge.kind === "skill" || badge.kind === "command";
    return (
      <View
        ref={ref}
        collapsable={false}
        style={isCommand ? [styles.pill, styles.commandPill] : styles.pill}
        testID={`composer-badge-${badge.kind}`}
      >
        <View style={styles.icon}>
          <BadgeIcon badge={badge} />
        </View>
        <Text style={styles.label} numberOfLines={1}>
          {badge.label}
        </Text>
      </View>
    );
  },
);

const styles = StyleSheet.create((theme) => ({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: theme.spacing[1],
    height: composerLineHeight(theme) - 2,
    paddingHorizontal: theme.spacing[1.5],
    borderRadius: theme.borderRadius.md,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface2,
  },
  // Commands and skills carry a soft accent tint; the label keeps full text contrast.
  commandPill: {
    backgroundColor: mixHexColors(theme.colors.surface2, theme.colors.accent, 0.16),
    borderColor: mixHexColors(theme.colors.border, theme.colors.accent, 0.4),
  },
  icon: {
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  label: {
    flexShrink: 1,
    // About 24 characters, then an ellipsis.
    maxWidth: theme.fontSize.base * 13,
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
    lineHeight: theme.fontSize.base,
  },
}));
