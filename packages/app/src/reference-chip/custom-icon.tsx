import { createElement, useMemo, type CSSProperties } from "react";
import { Text, type TextStyle } from "react-native";
import type { ComposerBadgeIcon } from "@/composer/mentions";
import { isWeb } from "@/constants/platform";
import { PluginIconView } from "@/plugins/icons";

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

function VectorIcon({
  icon,
  size,
  color,
}: {
  icon: Exclude<ComposerBadgeIcon, { kind: "emoji" }>;
  size: number;
  color: string;
}) {
  const pluginIcon = useMemo(() => (icon.kind === "svg" ? { svg: icon.svg } : icon.name), [icon]);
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
  return <VectorIcon icon={icon} size={size} color={color} />;
}
