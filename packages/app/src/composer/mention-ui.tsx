import type { TFunction } from "i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { AgentProfileGlyph } from "@/agent-profiles";
import type { AutocompleteOption, AutocompleteStatus } from "@/components/ui/autocomplete";
import { orderAutocompleteOptions } from "@/components/ui/autocomplete-utils";
import { findHighlightRanges } from "@/components/ui/highlighted-text-segments";
import { ProjectIconView } from "@/components/project-icon-view";
import { useProviderIcon } from "@/components/provider-icons";
import {
  filterAndRankAgentMentionEntries,
  filterAndRankModelAutocompleteEntries,
  resolveAgentMentionScope,
  type AgentMentionEntry,
  type AgentMentionRange,
  type MentionTagKind,
  type ModelAutocompleteEntry,
  type ModelMentionRange,
} from "@/composer/mentions";
import { projectIconDataUri, useProjectIcon } from "@/projects/icons";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import type { Theme } from "@/styles/theme";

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
