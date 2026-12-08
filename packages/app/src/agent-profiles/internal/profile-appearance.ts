import { BUILTIN_PROVIDER_ICON_NAMES } from "@getpaseo/protocol/provider-icon-names";
import { IDENTITY_COLOR_NAMES, type IdentityColorName } from "@/styles/identity-colors";

/**
 * A profile's icon is a key into a fixed registry, not a glyph. The value is
 * stored in daemon config and drawn by every client, so it has to survive being
 * rendered by an app version that ships a different icon set — an unknown key
 * falls back to the default glyph rather than showing the raw string.
 *
 * Order is what the grid draws, five to a row: related icons sit together so
 * scanning the grid is scanning categories, not thirty unrelated shapes.
 */
export const AGENT_PROFILE_ICON_KEYS = [
  "code",
  "terminal",
  "bug",
  "wrench",
  "hammer",

  "flask",
  "testTube",
  "microscope",
  "search",
  "eye",

  "palette",
  "feather",
  "pencil",
  "fileText",
  "book",

  "rocket",
  "package",
  "boxes",
  "server",
  "database",

  "cpu",
  "cloud",
  "globe",
  "gitBranch",
  "layers",

  "compass",
  "brain",
  "sparkles",
  "shield",
] as const;

export type AgentProfileIconKey = (typeof AGENT_PROFILE_ICON_KEYS)[number];

/** Reuses the host identity palette so a profile and a host name read as one family. */
export type AgentProfileColor = "none" | IdentityColorName;

export const AGENT_PROFILE_COLORS: readonly AgentProfileColor[] = ["none", ...IDENTITY_COLOR_NAMES];

export function isAgentProfileIconKey(value: string | undefined): value is AgentProfileIconKey {
  return AGENT_PROFILE_ICON_KEYS.some((key) => key === value);
}

export function isAgentProfileColor(value: string | undefined): value is AgentProfileColor {
  return AGENT_PROFILE_COLORS.some((color) => color === value);
}

export const AGENT_PROFILE_EMOJIS = [
  "😀",
  "😎",
  "🤖",
  "🧠",
  "💡",
  "🔥",
  "⚡",
  "🚀",
  "🎯",
  "🛠️",
  "🐛",
  "🧪",
  "🔍",
  "📝",
  "📚",
  "🎨",
  "🧩",
  "📦",
  "🔒",
  "🌐",
  "☁️",
  "🐙",
  "🦄",
  "🐱",
  "🦊",
  "🌱",
  "⭐",
  "💎",
  "🎉",
  "🏆",
] as const;

const EMOJI_PREFIX = "emoji:";
const PROVIDER_PREFIX = "provider:";
const EMOJI_PATTERN = /^\p{Extended_Pictographic}/u;

export type AgentProfileIconValue =
  | { kind: "key"; key: AgentProfileIconKey }
  | { kind: "emoji"; emoji: string }
  | { kind: "provider"; providerId: string };

export function emojiProfileIcon(emoji: string): string {
  return `${EMOJI_PREFIX}${emoji}`;
}

export function providerProfileIcon(providerId: string): string {
  return `${PROVIDER_PREFIX}${providerId}`;
}

/** Anything unrecognised means "not chosen": the glyph and colour both default. */
export function resolveAgentProfileIcon(value: string | undefined): AgentProfileIconValue | null {
  if (isAgentProfileIconKey(value)) {
    return { kind: "key", key: value };
  }
  if (value?.startsWith(EMOJI_PREFIX)) {
    const emoji = value.slice(EMOJI_PREFIX.length);
    return emoji && EMOJI_PATTERN.test(emoji) ? { kind: "emoji", emoji } : null;
  }
  if (value?.startsWith(PROVIDER_PREFIX)) {
    const providerId = value.slice(PROVIDER_PREFIX.length);
    return BUILTIN_PROVIDER_ICON_NAMES.some((id) => id === providerId)
      ? { kind: "provider", providerId }
      : null;
  }
  return null;
}

/** First grapheme of free text, if it starts with an emoji; used by the paste input. */
export function extractSingleEmoji(text: string): string | null {
  const trimmed = text.trim();
  if (!EMOJI_PATTERN.test(trimmed)) {
    return null;
  }
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const part of segmenter.segment(trimmed)) {
    return part.segment;
  }
  return null;
}

export function resolveAgentProfileColor(value: string | undefined): AgentProfileColor {
  return isAgentProfileColor(value) ? value : "none";
}
