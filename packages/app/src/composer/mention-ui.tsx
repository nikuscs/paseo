import type { TFunction } from "i18next";
import { memo, type ReactNode } from "react";
import { Text, View, type StyleProp, type TextStyle } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import Bot from "lucide-react-native/icons/bot";
import Layers from "lucide-react-native/icons/layers";
import Sparkles from "lucide-react-native/icons/sparkles";
import { AgentProfileGlyph } from "@/agent-profiles";
import { AppearanceText } from "@/appearance/text";
import type { AutocompleteOption, AutocompleteStatus } from "@/components/ui/autocomplete";
import { orderAutocompleteOptions } from "@/components/ui/autocomplete-utils";
import { findHighlightRanges } from "@/components/ui/highlighted-text-segments";
import { ProjectIconView } from "@/components/project-icon-view";
import { useProviderIcon } from "@/components/provider-icons";
import {
  filterAndRankAgentMentionEntries,
  filterAndRankModelAutocompleteEntries,
  parseMentionSegments,
  resolveAgentMentionScope,
  type AgentMentionEntry,
  type AgentMentionRange,
  type MentionTagKind,
  type MentionTagSegment,
  type ModelAutocompleteEntry,
  type ModelMentionRange,
} from "@/composer/mentions";
import { projectIconDataUri, useProjectIcon } from "@/projects/icons";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { ICON_SIZE, type Theme } from "@/styles/theme";

// Icons

function ProviderIcon({
  provider,
  serverId,
  size,
  color = "",
}: {
  provider: string;
  serverId?: string | null;
  size: number;
  color?: string;
}) {
  const Icon = useProviderIcon(provider, serverId);
  return <Icon size={size} color={color} />;
}

/** A provider's brand mark in muted ink, for menu rows. */
export const MutedProviderIcon = withUnistyles(ProviderIcon, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
}));

/** A provider's brand mark in full ink, for inline badges. */
export const ForegroundProviderIcon = withUnistyles(ProviderIcon, (theme: Theme) => ({
  color: theme.colors.foreground,
}));

// The initial sits in a 12–14px square, below the smallest font-size token.
const INITIAL_FONT_SIZE = 8;

/** A project's icon, or its colored initial, keyed on the folder like the sidebar. */
export function MentionProjectIcon({
  serverId,
  rootPath,
  name,
  size,
}: {
  serverId: string;
  rootPath: string;
  name: string;
  size: number;
}) {
  const { icon } = useProjectIcon({ serverId, cwd: rootPath });
  return (
    <ProjectIconView
      iconDataUri={projectIconDataUri(icon)}
      initial={name.trim().charAt(0).toUpperCase() || "?"}
      projectViewKey={rootPath}
      size={size}
      textStyle={iconStyles.initial}
    />
  );
}

const iconStyles = StyleSheet.create((theme) => ({
  initial: {
    fontSize: INITIAL_FONT_SIZE,
    fontWeight: theme.fontWeight.semibold,
  },
}));

// `#` menu rows

const AUTOCOMPLETE_PROVIDER_ICON_SIZE = 14;

export type ModelAutocompleteOption = AutocompleteOption & {
  type: "model_entry";
  entry: ModelAutocompleteEntry;
  mention: ModelMentionRange;
};

export function buildModelAutocompleteOptions(input: {
  entries: readonly ModelAutocompleteEntry[];
  mention: ModelMentionRange;
  serverId: string;
  t: TFunction;
}): ModelAutocompleteOption[] {
  const matches = filterAndRankModelAutocompleteEntries(input.entries, input.mention.query);
  return orderAutocompleteOptions(matches).map((entry) => {
    const leading =
      entry.kind === "profile" ? (
        <AgentProfileGlyph
          icon={entry.profileIcon}
          color={entry.profileColor}
          provider={entry.provider}
          serverId={input.serverId}
          size={AUTOCOMPLETE_PROVIDER_ICON_SIZE}
        />
      ) : (
        <MutedProviderIcon
          provider={entry.provider}
          serverId={input.serverId}
          size={AUTOCOMPLETE_PROVIDER_ICON_SIZE}
        />
      );

    return {
      type: "model_entry",
      id: entry.id,
      label: entry.label,
      icon: "model",
      leading,
      labelMatches: findHighlightRanges(input.mention.query, entry.label),
      description: entry.description,
      tag: entry.kind === "profile" ? input.t("agentAutocomplete.profileTag") : entry.providerLabel,
      entry,
      mention: input.mention,
    };
  });
}

export function resolveModelAutocompleteMenu(input: {
  options: () => ModelAutocompleteOption[];
  isLoading: boolean;
  hasEntries: boolean;
  t: TFunction;
}): { options: ModelAutocompleteOption[]; status: AutocompleteStatus | null } {
  const options = input.options();
  if (options.length === 0 && input.isLoading && !input.hasEntries) {
    return {
      options: [],
      status: { kind: "loading", message: input.t("agentAutocomplete.loadingModels") },
    };
  }
  return { options, status: null };
}

// `$` menu rows

/** Hundreds of agents can be open across workspaces; the menu shows the best matches. */
const MAX_OPTIONS = 100;

export type AgentMentionOption = AutocompleteOption & {
  type: "agent_mention";
  entry: AgentMentionEntry;
  mention: AgentMentionRange;
};

function renderLeading(entry: AgentMentionEntry, serverId: string) {
  if (entry.kind !== "agent" && entry.projectRootPath) {
    return (
      <MentionProjectIcon
        serverId={serverId}
        rootPath={entry.projectRootPath}
        name={entry.label}
        size={AUTOCOMPLETE_PROVIDER_ICON_SIZE}
      />
    );
  }
  if (entry.provider) {
    return (
      <MutedProviderIcon
        provider={entry.provider}
        serverId={serverId}
        size={AUTOCOMPLETE_PROVIDER_ICON_SIZE}
      />
    );
  }
  return undefined;
}

function resolveTag(entry: AgentMentionEntry, t: TFunction): string {
  if (entry.kind === "project") return t("agentAutocomplete.projectTag");
  if (entry.kind === "workspace") return t("agentAutocomplete.workspaceTag");
  if (entry.isRunning) return t("agentAutocomplete.runningAgentTag");
  return t("agentAutocomplete.agentTag");
}

/**
 * A project row says what picking it does: inside `paseo/` it stands for the whole project,
 * at the top level it counts the workspaces it opens. Inside a project, workspace rows drop the
 * project name they would all repeat.
 */
function resolveDescription(entry: AgentMentionEntry, isScoped: boolean, t: TFunction): string {
  if (entry.kind === "workspace" && isScoped) return entry.directory ?? entry.description;
  if (entry.kind !== "project") return entry.description;
  if (isScoped) return `${t("agentAutocomplete.wholeProject")} · ${entry.description}`;
  const count = entry.workspaceCount ?? 0;
  if (count <= 1) return entry.description;
  return `${t("agentAutocomplete.workspaceCount", { count })} · ${entry.description}`;
}

export function buildAgentMentionOptions(input: {
  entries: readonly AgentMentionEntry[];
  mention: AgentMentionRange;
  serverId: string;
  t: TFunction;
}): AgentMentionOption[] {
  const scope = resolveAgentMentionScope(input.entries, input.mention.query);
  const isScoped = scope !== null;
  const highlightQuery = scope ? scope.workspaceQuery : input.mention.query;
  const matches = filterAndRankAgentMentionEntries(input.entries, input.mention.query).slice(
    0,
    MAX_OPTIONS,
  );
  return orderAutocompleteOptions(matches).map((entry) => ({
    type: "agent_mention",
    id: entry.id,
    label: entry.label,
    icon: entry.kind === "agent" ? "model" : "directory",
    leading: renderLeading(entry, input.serverId),
    labelMatches: findHighlightRanges(highlightQuery, entry.label),
    description: resolveDescription(entry, isScoped, input.t) || undefined,
    tag: resolveTag(entry, input.t),
    entry,
    mention: input.mention,
  }));
}

// Tags in sent messages

const ChipSparkles = withUnistyles(Sparkles, (theme: Theme) => ({
  color: theme.colors.accentBright,
  size: theme.iconSize.xs,
}));
const ChipBot = withUnistyles(Bot, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
  size: theme.iconSize.xs,
}));
const ChipLayers = withUnistyles(Layers, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
  size: theme.iconSize.xs,
}));

function AgentChipIcon({ serverId, agentId }: { serverId: string; agentId: string }) {
  const provider = useSessionStore(
    (state) => state.sessions[serverId]?.agents?.get(agentId)?.provider,
  );
  if (!provider) return <ChipBot />;
  return <ForegroundProviderIcon provider={provider} serverId={serverId} size={ICON_SIZE.xs} />;
}

function MentionChipIcon({ segment, serverId }: { segment: MentionTagSegment; serverId: string }) {
  switch (segment.kind) {
    case "agent":
      return <AgentChipIcon serverId={serverId} agentId={segment.ref} />;
    case "model":
      return (
        <ForegroundProviderIcon
          provider={segment.ref.split("/")[0] ?? segment.ref}
          serverId={serverId}
          size={ICON_SIZE.xs}
        />
      );
    case "workspace":
    case "project":
      return (
        <MentionProjectIcon
          serverId={serverId}
          rootPath={segment.ref}
          name={segment.name}
          size={ICON_SIZE.xs}
        />
      );
    case "profile":
      return <ChipLayers />;
  }
}

/**
 * A sent message with its tags drawn as the badges the composer showed. The text stays the
 * message: copying it copies what the agent received.
 */
export const MentionText = memo(function MentionText({
  text,
  serverId,
  style,
  dataSet,
}: {
  text: string;
  /** Without a host, agent and project chips fall back to plain icons. */
  serverId?: string;
  style: StyleProp<TextStyle>;
  dataSet?: Record<string, string>;
}) {
  // Keys are text offsets: stable for a sent message and unique per segment.
  let offset = 0;
  const children: ReactNode[] = parseMentionSegments(text).map((segment) => {
    const key = String(offset);
    if (segment.type === "text") {
      offset += segment.text.length;
      return segment.text;
    }
    offset += segment.raw.length;
    const isSkill = segment.type === "skill";
    return (
      <View
        key={key}
        style={isSkill ? [chipStyles.chip, chipStyles.skillChip] : chipStyles.chip}
        accessibilityLabel={segment.name}
      >
        {isSkill ? (
          <ChipSparkles />
        ) : (
          <MentionChipIcon segment={segment} serverId={serverId ?? ""} />
        )}
        <Text style={chipStyles.label} numberOfLines={1}>
          {segment.name}
        </Text>
      </View>
    );
  });
  return (
    <AppearanceText selectable style={style} dataSet={dataSet}>
      {children}
    </AppearanceText>
  );
});

const chipStyles = StyleSheet.create((theme) => ({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[1.5],
    borderRadius: theme.borderRadius.md,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface2,
    maxWidth: 260,
  },
  skillChip: {
    borderColor: theme.colors.borderAccent,
  },
  label: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
}));

function findTagWorkspace(
  workspaces: readonly WorkspaceDescriptor[],
  tag: { kind: MentionTagKind; ref: string },
): WorkspaceDescriptor | undefined {
  const exact = workspaces.find((workspace) => workspace.workspaceDirectory === tag.ref);
  if (tag.kind === "workspace" || exact) return exact;
  return workspaces
    .filter((workspace) => workspace.projectRootPath === tag.ref)
    .sort(
      (a, b) => (b.lastUserMessageAt?.getTime() ?? 0) - (a.lastUserMessageAt?.getTime() ?? 0),
    )[0];
}

/**
 * Opens what a tag in a reply points at. A project opens its checkout in the project folder,
 * or its most recently used workspace when that folder has none.
 */
export function openMentionTag(serverId: string, tag: { kind: MentionTagKind; ref: string }): void {
  if (tag.kind === "agent") {
    navigateToAgent({ serverId, agentId: tag.ref });
    return;
  }
  if (tag.kind !== "workspace" && tag.kind !== "project") return;
  const workspaces = [
    ...(useSessionStore.getState().sessions[serverId]?.workspaces.values() ?? []),
  ];
  const target = findTagWorkspace(workspaces, tag);
  if (target) navigateToWorkspace({ serverId, workspaceId: target.id });
}
