import { useMemo } from "react";
import type { TFunction } from "i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { AgentProfileGlyph } from "@/agent-profiles";
import type { AutocompleteOption } from "@/components/ui/autocomplete";
import { orderAutocompleteOptions } from "@/components/ui/autocomplete-utils";
import { findHighlightRanges } from "@/components/ui/highlighted-text-segments";
import { ProjectIconView } from "@/components/project-icon-view";
import { useProviderIcon } from "@/components/provider-icons";
import {
  MENTION_MATCH_OPTIONS,
  resolveAgentMentionScope,
  type AgentMentionEntry,
  type ComposerBadgeIcon,
  type MentionTagKind,
  type TriggerMentionRange,
} from "@/composer/mentions";
import { CustomChipIcon } from "@/reference-chip/custom-icon";
import { createProjectIconTarget } from "@/projects/icon-target";
import { useProjectIcons } from "@/projects/icons";
import { createProjectViewKey } from "@/projects/workspace-structure";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import type { Theme } from "@/styles/theme";
import { projectIconPlaceholderLabelFromDisplayName } from "@/utils/project-display-name";
import { formatCompactTimeAgo } from "@/utils/time";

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
const MutedProviderIcon = withUnistyles(ProviderIcon, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
}));

/** A provider's brand mark in full ink, for inline badges. */
export const ForegroundProviderIcon = withUnistyles(ProviderIcon, (theme: Theme) => ({
  color: theme.colors.foreground,
}));

// The initial sits in a 12–14px square, below the smallest font-size token.
const INITIAL_FONT_SIZE = 8;

/** A project's icon as the sidebar draws it: its image, or its initial on its color. */
export function MentionProjectIcon({
  serverId,
  rootPath,
  name,
  size,
}: {
  serverId: string;
  rootPath: string;
  /** Letters the square only while the host lists no project for the folder. */
  name: string;
  size: number;
}) {
  const project = useSessionStore((state) => {
    for (const candidate of state.sessions[serverId]?.projects.values() ?? []) {
      if (candidate.projectRootPath === rootPath) return candidate;
    }
    return undefined;
  });
  // The sidebar's lookup, by project: a lookup by folder never returns a custom icon.
  const target = useMemo(() => {
    if (!project) return null;
    return createProjectIconTarget({
      projectViewKey: project.projectKey
        ? createProjectViewKey({ kind: "equivalence", projectKey: project.projectKey })
        : createProjectViewKey({ kind: "placement", serverId, projectId: project.projectId }),
      placement: {
        serverId,
        projectId: project.projectId,
        iconWorkingDir: project.projectRootPath,
        customIconRevision: project.projectCustomIconRevision,
        iconRevision: project.projectIconRevision,
      },
    });
  }, [project, serverId]);
  const targets = useMemo(() => (target ? [target] : []), [target]);
  const icons = useProjectIcons({ projects: targets });
  const projectViewKey = target?.projectViewKey ?? rootPath;
  const label = project ? (project.projectCustomName ?? project.projectDisplayName) : name;
  return (
    <ProjectIconView
      iconDataUri={icons.get(projectViewKey) ?? null}
      initial={projectIconPlaceholderLabelFromDisplayName(label).charAt(0).toUpperCase() || "?"}
      projectViewKey={projectViewKey}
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

const AUTOCOMPLETE_PROVIDER_ICON_SIZE = 14;

/** A plugin's icon in muted ink, for menu rows. */
const MutedCustomIcon = withUnistyles(CustomChipIcon, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
}));

export function renderCustomMentionIcon(icon: ComposerBadgeIcon) {
  return <MutedCustomIcon icon={icon} size={AUTOCOMPLETE_PROVIDER_ICON_SIZE} />;
}

// `$` menu rows

export type AgentMentionOption = AutocompleteOption & {
  type: "agent_mention";
  entry: AgentMentionEntry;
  mention: TriggerMentionRange;
};

function renderLeading(entry: AgentMentionEntry, serverId: string) {
  if (entry.customIcon) return renderCustomMentionIcon(entry.customIcon);
  if (entry.kind === "profile") {
    return (
      <AgentProfileGlyph
        icon={entry.profileIcon}
        color={entry.profileColor}
        provider={entry.provider}
        serverId={serverId}
        size={AUTOCOMPLETE_PROVIDER_ICON_SIZE}
      />
    );
  }
  if (entry.agentProject) {
    return (
      <MentionProjectIcon
        serverId={serverId}
        rootPath={entry.agentProject.rootPath}
        name={entry.agentProject.name}
        size={AUTOCOMPLETE_PROVIDER_ICON_SIZE}
      />
    );
  }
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

function resolveOptionIcon(entry: AgentMentionEntry): "directory" | "model" | "skill" | "plugin" {
  if (entry.kind === "workspace" || entry.kind === "project") return "directory";
  if (entry.kind === "skill" || entry.kind === "plugin") return entry.kind;
  return "model";
}

function resolveSection(entry: AgentMentionEntry, t: TFunction): string {
  if (entry.kind === "project") return t("agentAutocomplete.projectsSection");
  if (entry.kind === "workspace") return t("agentAutocomplete.workspacesSection");
  if (entry.kind === "profile") return t("agentAutocomplete.profilesSection");
  if (entry.kind === "model") return t("agentAutocomplete.modelsSection");
  if (entry.kind === "skill") return t("agentAutocomplete.skillsSection");
  if (entry.kind === "plugin") return entry.sectionTitle ?? t("agentAutocomplete.agentsSection");
  return t("agentAutocomplete.agentsSection");
}

/** The tag after the name: a model's provider, which the section header does not say. */
function resolveTag(entry: AgentMentionEntry, t: TFunction): string | undefined {
  if (entry.tag !== undefined) return entry.tag;
  if (entry.kind === "model") return entry.providerLabel;
  return entry.isRunning ? t("agentAutocomplete.runningAgentTag") : undefined;
}

/**
 * A project row says what picking it does: inside `paseo/` it stands for the whole project,
 * at the top level it counts the workspaces it opens. Inside a project, workspace rows drop the
 * project name they would all repeat.
 */
function resolveDescription(entry: AgentMentionEntry, isScoped: boolean, t: TFunction): string {
  if (entry.kind === "workspace" && isScoped) return entry.detailsInProject ?? entry.description;
  if (entry.kind !== "project") return entry.description;
  if (isScoped) return `${t("agentAutocomplete.wholeProject")} · ${entry.description}`;
  const count = entry.workspaceCount ?? 0;
  if (count <= 1) return entry.description;
  return `${t("agentAutocomplete.workspaceCount", { count })} · ${entry.description}`;
}

export function buildAgentMentionOptions(input: {
  entries: readonly AgentMentionEntry[];
  /** `entries` ranked against the mention's query, best first. */
  matches: readonly AgentMentionEntry[];
  mention: TriggerMentionRange;
  serverId: string;
  t: TFunction;
}): AgentMentionOption[] {
  const scope = resolveAgentMentionScope(input.entries, input.mention.query);
  const isScoped = scope !== null;
  const highlightQuery = scope ? scope.workspaceQuery : input.mention.query;
  return orderAutocompleteOptions(input.matches).map((entry) => ({
    type: "agent_mention",
    id: entry.id,
    label: entry.displayLabel ?? entry.label,
    icon: resolveOptionIcon(entry),
    leading: renderLeading(entry, input.serverId),
    labelMatches: findHighlightRanges(
      highlightQuery,
      entry.displayLabel ?? entry.label,
      MENTION_MATCH_OPTIONS,
    ),
    description: resolveDescription(entry, isScoped, input.t) || undefined,
    // A running agent says so in the slot where the other rows say when they were last used.
    tag: resolveTag(entry, input.t),
    trailingText:
      entry.trailingText ??
      (entry.lastActivityAt && !entry.isRunning
        ? formatCompactTimeAgo(new Date(entry.lastActivityAt))
        : undefined),
    section: resolveSection(entry, input.t),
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
