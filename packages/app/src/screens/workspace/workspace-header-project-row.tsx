import { type ReactElement, useMemo } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { ProjectIconImage } from "@/components/project-icon-image";
import { projectIconRadius, ProjectIconView } from "@/components/project-icon-view";
import { SvgIcon } from "@/components/provider-icons";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useAppSettings } from "@/hooks/use-settings";
import { HostBadge } from "@/hosts/host-badge";
import { useHostBadges } from "@/hosts/use-host-badges";
import { useLucideIcon } from "@/plugins/lucide-catalog";
import {
  usePluginWorkspaceHeaderIcon,
  type ResolvedWorkspaceHeaderIcon,
} from "@/plugins/workspace-header-icon";
import { createProjectIconTarget } from "@/projects/icon-target";
import { useProjectIcons } from "@/projects/icons";
import { createProjectViewKey } from "@/projects/workspace-structure";
import { useSessionStore } from "@/stores/session-store";
import type { Theme } from "@/styles/theme";
import { projectIconPlaceholderLabelFromDisplayName } from "@/utils/project-display-name";

const HEADER_PROJECT_ICON_SIZE = 12;
const COMPACT_HEADER_PROJECT_ICON_SIZE = 22;
const INITIAL_FONT_SIZE = 7;
const COMPACT_INITIAL_FONT_SIZE = 11;

const headerIconThemeMapping = (theme: Theme) => ({
  backdrop: theme.colors.surface0,
  fallbackColor: theme.colors.foregroundMuted,
});

function PluginLucideHeaderIcon({
  name,
  size,
  color,
}: {
  name: string;
  size: number;
  color: string;
}) {
  const Lucide = useLucideIcon(name);
  if (!Lucide) return null;
  return <Lucide size={size} color={color} />;
}

function PluginResolvedHeaderIcon({
  resolved,
  size,
  fallbackColor,
  fallback,
}: {
  resolved: ResolvedWorkspaceHeaderIcon;
  size: number;
  fallbackColor: string;
  fallback: ReactElement;
}) {
  const imageStyle = useMemo(
    () => ({
      width: size,
      height: size,
      borderRadius:
        resolved.kind === "image" && resolved.borderRadiusRatio !== undefined
          ? Math.round(size * resolved.borderRadiusRatio)
          : projectIconRadius(size),
      overflow: "hidden" as const,
    }),
    [resolved, size],
  );
  const emojiStyle = useMemo(
    () => ({
      fontSize: Math.max(10, Math.round(size * 0.85)),
      lineHeight: size + 2,
      textAlign: "center" as const,
    }),
    [size],
  );

  switch (resolved.kind) {
    case "image":
      return (
        <ProjectIconImage dataUri={resolved.imageUri} fallback={fallback} style={imageStyle} />
      );
    case "svg":
      return <SvgIcon svg={resolved.svg} size={size} color={resolved.color ?? fallbackColor} />;
    case "emoji":
      return <Text style={emojiStyle}>{resolved.emoji}</Text>;
    case "lucide":
      return <PluginLucideHeaderIcon name={resolved.name} size={size} color={fallbackColor} />;
  }
}

function HeaderProjectIconContent({
  serverId,
  workspaceId,
  agentId,
  fallbackLabel,
  size,
  isCompact,
  backdrop,
  fallbackColor,
}: {
  serverId: string;
  workspaceId: string;
  agentId?: string;
  fallbackLabel: string;
  size: number;
  isCompact: boolean;
  backdrop: string;
  fallbackColor: string;
}) {
  const workspace = useSessionStore((state) =>
    state.sessions[serverId]?.workspaces.get(workspaceId),
  );
  const project = useSessionStore((state) => {
    const session = state.sessions[serverId];
    const ws = session?.workspaces.get(workspaceId);
    if (!ws?.projectId) return undefined;
    return session?.projects.get(ws.projectId);
  });
  const pluginContext = useMemo(
    () => ({
      hostId: serverId,
      workspaceId,
      agentId,
      workspaceDirectory: workspace?.workspaceDirectory,
      projectId: workspace?.projectId ?? undefined,
      backdrop,
    }),
    [serverId, workspaceId, agentId, workspace?.workspaceDirectory, workspace?.projectId, backdrop],
  );
  const pluginIcon = usePluginWorkspaceHeaderIcon(serverId, pluginContext);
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
  const projectViewKey = target?.projectViewKey ?? fallbackLabel;
  const label = project ? (project.projectCustomName ?? project.projectDisplayName) : fallbackLabel;
  const initial = projectIconPlaceholderLabelFromDisplayName(label).charAt(0).toUpperCase() || "?";
  const iconDataUri = icons.get(projectViewKey) ?? null;
  const defaultIcon = useMemo(
    () => (
      <ProjectIconView
        iconDataUri={iconDataUri}
        initial={initial}
        projectViewKey={projectViewKey}
        size={size}
        textStyle={isCompact ? styles.compactProjectIconInitial : styles.projectIconInitial}
      />
    ),
    [iconDataUri, initial, projectViewKey, size, isCompact],
  );
  return (
    <View
      style={styles.projectIcon}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      testID="workspace-header-project-icon"
    >
      {pluginIcon ? (
        <PluginResolvedHeaderIcon
          resolved={pluginIcon}
          size={size}
          fallbackColor={fallbackColor}
          fallback={defaultIcon}
        />
      ) : (
        defaultIcon
      )}
    </View>
  );
}

const ThemedHeaderProjectIconContent = withUnistyles(HeaderProjectIconContent);

/** Leading project (or plugin-supplied) icon for the workspace header, gated by Appearance. */
export function WorkspaceHeaderProjectIcon({
  serverId,
  workspaceId,
  agentId,
  fallbackLabel,
}: {
  serverId: string;
  workspaceId?: string;
  agentId?: string;
  fallbackLabel: string;
}) {
  const isCompact = useIsCompactFormFactor();
  const { settings } = useAppSettings();
  if (!settings.workspaceHeaderProjectIcon || !workspaceId) return null;
  return (
    <ThemedHeaderProjectIconContent
      serverId={serverId}
      workspaceId={workspaceId}
      agentId={agentId}
      fallbackLabel={fallbackLabel}
      size={isCompact ? COMPACT_HEADER_PROJECT_ICON_SIZE : HEADER_PROJECT_ICON_SIZE}
      isCompact={isCompact}
      uniProps={headerIconThemeMapping}
    />
  );
}

/**
 * Which project the workspace belongs to, and which machine it runs on. A workspace with no project
 * shows only the machine.
 *
 * Compact gets both, on their own line under the workspace name: this header is the only thing on
 * screen that says where the workspace lives, because the sidebar that normally carries the host
 * badge is closed. It still follows the host's own badge setting, so a purely local setup stays
 * quiet. A project name that only repeats the workspace name is dropped on wide, where the two sit
 * side by side, and kept on compact, where the line exists for the host anyway.
 */
export function WorkspaceHeaderProjectRow({
  subtitle,
  isSubtitleDistinct,
  serverId,
}: {
  subtitle: string | null;
  isSubtitleDistinct: boolean;
  serverId: string;
}) {
  const isCompact = useIsCompactFormFactor();
  const hostBadge = useHostBadges({ enabled: isCompact }).get(serverId) ?? null;
  const showProject = subtitle !== null && (isSubtitleDistinct || isCompact);
  if (!showProject && !hostBadge) {
    return null;
  }
  return (
    <View style={styles.row}>
      {showProject ? (
        <Text
          testID="workspace-header-subtitle"
          style={[styles.project, isCompact ? styles.projectCompact : styles.projectWide]}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
      ) : null}
      {showProject && hostBadge ? <Text style={styles.separator}>·</Text> : null}
      {hostBadge ? <HostBadge badge={hostBadge} /> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // The compact header stretches this row to its available title width. Within that width,
  // the project truncates and HostBadge yields its label while retaining its fixed icon.
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    minWidth: 0,
    flexShrink: 1,
  },
  projectIcon: {
    flexShrink: 0,
  },
  projectIconInitial: {
    fontSize: INITIAL_FONT_SIZE,
    fontWeight: theme.fontWeight.semibold,
  },
  compactProjectIconInitial: {
    fontSize: COMPACT_INITIAL_FONT_SIZE,
    fontWeight: theme.fontWeight.semibold,
  },
  project: {
    color: theme.colors.foregroundMuted,
    flexShrink: 1,
    minWidth: 0,
  },
  projectCompact: {
    fontSize: theme.fontSize.sm,
  },
  projectWide: {
    fontSize: theme.fontSize.base,
  },
  separator: {
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 0,
  },
}));
