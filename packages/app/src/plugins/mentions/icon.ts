import { findSvgIconProblem, type PluginSerializableIcon } from "@getpaseo/plugin";
import type { PluginMentionIcon } from "@getpaseo/plugin/client";
import type { ComposerBadgeIcon } from "@/composer/mentions";
import { isLucideIconName, parseSerializablePluginIcon } from "../icons";

const MAX_EMOJI_LENGTH = 16;

function isEmojiIcon(icon: unknown): icon is { readonly emoji: string } {
  return (
    typeof icon === "object" && icon !== null && typeof Reflect.get(icon, "emoji") === "string"
  );
}

/** Validates a mention icon once, at registration or when a source hands one over. */
export function parseMentionIcon(owner: string, icon: PluginMentionIcon): PluginMentionIcon {
  if (isEmojiIcon(icon)) {
    const emoji = icon.emoji.trim();
    if (!emoji || emoji.length > MAX_EMOJI_LENGTH) {
      throw new Error(`${owner} has an invalid icon: expected a short emoji`);
    }
    return { emoji };
  }
  return parseSerializablePluginIcon(owner, icon as PluginSerializableIcon);
}

/** The icon a badge can store, or undefined when the plugin's icon is unusable. Never throws. */
export function mentionIconToBadgeIcon(
  icon: PluginMentionIcon | undefined,
): ComposerBadgeIcon | undefined {
  if (icon === undefined) return undefined;
  if (isEmojiIcon(icon)) {
    const emoji = icon.emoji.trim();
    return emoji && emoji.length <= MAX_EMOJI_LENGTH ? { kind: "emoji", emoji } : undefined;
  }
  if (typeof icon === "string") {
    const name = icon.trim();
    return isLucideIconName(name) ? { kind: "lucide", name } : undefined;
  }
  if (typeof icon === "object" && icon !== null && typeof Reflect.get(icon, "svg") === "string") {
    const svg = (icon as { svg: string }).svg.trim();
    return findSvgIconProblem(svg) === null ? { kind: "svg", svg } : undefined;
  }
  return undefined;
}
