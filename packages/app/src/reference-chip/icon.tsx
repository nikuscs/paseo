import Bot from "lucide-react-native/icons/bot";
import Folder from "lucide-react-native/icons/folder";
import ImageIcon from "lucide-react-native/icons/image";
import Puzzle from "lucide-react-native/icons/puzzle";
import Sparkles from "lucide-react-native/icons/sparkles";
import SquareSlash from "lucide-react-native/icons/square-slash";
import { withUnistyles } from "react-native-unistyles";
import { AgentProfileGlyph } from "@/agent-profiles";
import { MaterialFileIcon } from "@/components/material-file-icon";
import { useProviderIcon } from "@/components/provider-icons";
import { MentionProjectIcon } from "@/composer/mention-ui";
import { formatBadgeTooltip, splitMentionTags, type ComposerBadgeSpec } from "@/composer/mentions";
import { useSessionStore } from "@/stores/session-store";
import { chipAccent } from "./accent";
import { CustomChipIcon } from "./custom-icon";
import { baseName } from "./describe";
import { ImageChipThumbnail } from "./image-preview";
import type { Theme } from "@/styles/theme";

/*
 * The icon in front of a reference chip. Files show their material icon; models and agents
 * show their provider's mark in the chip's colour; the rest draw a lucide glyph in the colour
 * of their kind.
 */

const SkillIcon = withUnistyles(Sparkles, (theme: Theme) => ({ color: theme.colors.chip.skill }));
const CommandIcon = withUnistyles(SquareSlash, (theme: Theme) => ({
  color: theme.colors.chip.command,
}));
const FolderIcon = withUnistyles(Folder, (theme: Theme) => ({ color: theme.colors.chip.file }));
const PluginFallbackIcon = withUnistyles(Puzzle, (theme: Theme) => ({
  color: theme.colors.chip.plugin,
}));
const AgentFallbackIcon = withUnistyles(Bot, (theme: Theme) => ({
  color: theme.colors.chip.agent,
}));

function ProviderMark({
  provider,
  serverId,
  size,
  brandColors,
  fallbackColor,
}: {
  provider: string;
  serverId?: string;
  size: number;
  brandColors: Readonly<Record<string, string>>;
  fallbackColor: string;
}) {
  const Icon = useProviderIcon(provider, serverId);
  return <Icon size={size} color={brandColors[provider] ?? fallbackColor} />;
}

const ModelMark = withUnistyles(ProviderMark, (theme: Theme) => ({
  brandColors: theme.colors.chipBrand,
  fallbackColor: theme.colors.chip.model,
}));

const AgentMark = withUnistyles(ProviderMark, (theme: Theme) => ({
  brandColors: theme.colors.chipBrand,
  fallbackColor: theme.colors.chip.agent,
}));

const NO_BRANDS: Readonly<Record<string, string>> = {};

/** An agent chip without a provider (a sent message, a restored draft): the agent's own mark. */
function AgentIcon({
  badge,
  size,
  color,
}: {
  badge: ComposerBadgeSpec;
  size: number;
  color?: string;
}) {
  const tag = splitMentionTags(badge.text)[0];
  const agentId = tag?.type === "tag" ? tag.ref : undefined;
  const provider = useSessionStore((state) =>
    badge.serverId && agentId
      ? state.sessions[badge.serverId]?.agents?.get(agentId)?.provider
      : undefined,
  );
  if (color !== undefined) {
    return provider ? (
      <ProviderMark
        provider={provider}
        serverId={badge.serverId}
        size={size}
        brandColors={NO_BRANDS}
        fallbackColor={color}
      />
    ) : (
      <Bot size={size} color={color} />
    );
  }
  if (!provider) return <AgentFallbackIcon size={size} />;
  return <AgentMark provider={provider} serverId={badge.serverId} size={size} />;
}

/** The file a badge points at, without its line, for the icon its name picks. */
function fileNameOf(badge: ComposerBadgeSpec): string {
  const path = formatBadgeTooltip(badge.text)
    .replace(/#L\d.*$/i, "")
    .replace(/(?::\d+){1,2}(?:-\d+(?::\d+)?)?$/, "");
  return baseName(path) || badge.label;
}

function ThemedCustomIconBase({
  badge,
  size,
  colors,
}: {
  badge: ComposerBadgeSpec;
  size: number;
  colors: Theme["colors"];
}) {
  if (!badge.customIcon) return null;
  return <CustomChipIcon icon={badge.customIcon} size={size} color={chipAccent(colors, badge)} />;
}

const ThemedCustomIcon = withUnistyles(ThemedCustomIconBase, (theme: Theme) => ({
  colors: theme.colors,
}));

function TintedChipIcon({
  badge,
  size,
  color,
}: {
  badge: ComposerBadgeSpec;
  size: number;
  color: string;
}) {
  const { kind, provider, serverId } = badge;
  if (badge.customIcon && kind !== "image") {
    return <CustomChipIcon icon={badge.customIcon} size={size} color={color} inline />;
  }
  if ((kind === "model" || kind === "agent" || kind === "profile") && provider) {
    return (
      <ProviderMark
        provider={provider}
        serverId={serverId}
        size={size}
        brandColors={NO_BRANDS}
        fallbackColor={color}
      />
    );
  }
  if (kind === "agent") return <AgentIcon badge={badge} size={size} color={color} />;
  if (kind === "skill" || kind === "profile") return <Sparkles size={size} color={color} />;
  if (kind === "command") return <SquareSlash size={size} color={color} />;
  if (kind === "plugin") return <Puzzle size={size} color={color} />;
  if (kind === "directory" || kind === "project" || kind === "workspace") {
    return <Folder size={size} color={color} />;
  }
  if (kind === "image") return <ImageIcon size={size} color={color} />;
  return <MaterialFileIcon fileName={fileNameOf(badge)} size={size} />;
}

/**
 * `color` draws every glyph in that colour (web prose passes `currentColor`, so the icon takes
 * the link's ink). Without it, each glyph reads its kind's colour from the theme; those themed
 * wrappers render a `display: contents` div on web, which a <p> cannot hold.
 */
export function ReferenceChipIcon({
  badge,
  size,
  color,
}: {
  badge: ComposerBadgeSpec;
  size: number;
  color?: string;
}) {
  if (color !== undefined) {
    return <TintedChipIcon badge={badge} size={size} color={color} />;
  }
  const { kind, provider, serverId, projectRootPath, label } = badge;
  if (badge.customIcon && kind !== "image") return <ThemedCustomIcon badge={badge} size={size} />;
  if ((kind === "project" || kind === "workspace") && projectRootPath && serverId) {
    return (
      <MentionProjectIcon serverId={serverId} rootPath={projectRootPath} name={label} size={size} />
    );
  }
  if (kind === "model" && provider) {
    return <ModelMark provider={provider} serverId={serverId} size={size} />;
  }
  if (kind === "agent") {
    if (provider) return <AgentMark provider={provider} serverId={serverId} size={size} />;
    return <AgentIcon badge={badge} size={size} />;
  }
  if (kind === "profile") {
    return (
      <AgentProfileGlyph
        icon={badge.profileIcon}
        color={badge.profileColor}
        provider={provider}
        serverId={serverId}
        size={size}
      />
    );
  }
  if (kind === "skill") return <SkillIcon size={size} />;
  if (kind === "command") return <CommandIcon size={size} />;
  if (kind === "plugin") return <PluginFallbackIcon size={size} />;
  if (kind === "directory") return <FolderIcon size={size} />;
  if (kind === "image") return <ImageChipThumbnail badge={badge} size={size} />;
  return <MaterialFileIcon fileName={fileNameOf(badge)} size={size} />;
}
