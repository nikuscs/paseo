import { createElement, useContext, useEffect, useMemo, type CSSProperties } from "react";
import { Text, type TextStyle } from "react-native";
import type { ComposerBadgeIcon } from "@/composer/mentions";
import { isWeb } from "@/constants/platform";
import { isLucideIconName, PluginIconView } from "@/plugins/icons";
import { useLucideIcon } from "@/plugins/lucide-catalog";
import { SnapshotReadyContext } from "./image-preview";

/*
 * A badge's `customIcon`: an emoji, a Lucide name or an SVG a plugin chose. Plugins validate
 * Lucide names and SVG once at registration, so drawing trusts them. With `color` the emoji is a
 * plain <span> on web: web prose renders chips inside a <p>, which cannot hold the <div> that
 * react-native-web gives a Text.
 */

const EMOJI_SCALE = 0.85;

function emojiTextStyle(size: number): TextStyle {
  return { fontSize: size * EMOJI_SCALE, lineHeight: size + 2, textAlign: "center" };
}

function emojiSpanStyle(size: number): CSSProperties {
  return {
    display: "inline-block",
    width: size,
    fontSize: size * EMOJI_SCALE,
    lineHeight: `${size}px`,
    textAlign: "center",
  };
}

function EmojiIcon({ emoji, size, inline }: { emoji: string; size: number; inline?: boolean }) {
  if (isWeb && inline) return createElement("span", { style: emojiSpanStyle(size) }, emoji);
  return (
    <Text style={emojiTextStyle(size)} allowFontScaling={false}>
      {emoji}
    </Text>
  );
}

/**
 * Holds offscreen native Skia captures (`SnapshotReadyContext`) until the lazy Lucide catalog
 * chunk resolves, so the first Lucide chip on mobile never snapshots as a blank box.
 */
function LucideChipIcon({ name, size, color }: { name: string; size: number; color: string }) {
  const Lucide = useLucideIcon(name);
  const snapshotReady = useContext(SnapshotReadyContext);
  const waiting = Lucide === null && isLucideIconName(name);
  useEffect(() => {
    if (!waiting || !snapshotReady) return undefined;
    return snapshotReady.register();
  }, [snapshotReady, waiting]);
  if (!Lucide) return null;
  return createElement(Lucide, { size, color });
}

function SvgChipIcon({ svg, size, color }: { svg: string; size: number; color: string }) {
  const pluginIcon = useMemo(() => ({ svg }), [svg]);
  return <PluginIconView icon={pluginIcon} size={size} color={color} />;
}

export function CustomChipIcon({
  icon,
  size,
  color,
  inline,
}: {
  icon: ComposerBadgeIcon;
  size: number;
  color: string;
  /** Inside web prose: no Views, so the icon stays valid inside a <p>. */
  inline?: boolean;
}) {
  if (icon.kind === "emoji") return <EmojiIcon emoji={icon.emoji} size={size} inline={inline} />;
  if (icon.kind === "lucide") return <LucideChipIcon name={icon.name} size={size} color={color} />;
  return <SvgChipIcon svg={icon.svg} size={size} color={color} />;
}
