import { useMemo } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { ProjectIconView } from "@/components/project-icon-view";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useAppSettings } from "@/hooks/use-settings";
import { HostBadge } from "@/hosts/host-badge";
import { useHostBadges } from "@/hosts/use-host-badges";
import { createProjectIconTarget } from "@/projects/icon-target";
import { useProjectIcons } from "@/projects/icons";
import { createProjectViewKey } from "@/projects/workspace-structure";
import { useSessionStore } from "@/stores/session-store";
import { projectIconPlaceholderLabelFromDisplayName } from "@/utils/project-display-name";

const HEADER_PROJECT_ICON_SIZE = 16;
const COMPACT_HEADER_PROJECT_ICON_SIZE = 14;
const INITIAL_FONT_SIZE = 9;

function HeaderProjectIconContent({
  serverId,
  workspaceId,
  fallbackLabel,
  size,
}: {
  serverId: string;
  workspaceId: string;
  fallbackLabel: string;
  size: number;
}) {
  const project = useSessionStore((state) => {
    const session = state.sessions[serverId];
    const workspace = session?.workspaces.get(workspaceId);
    if (!workspace) return undefined;
    return session?.projects.get(workspace.projectId);
  });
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
  return (
    <View
      style={styles.projectIcon}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      testID="workspace-header-project-icon"
    >
      <ProjectIconView
        iconDataUri={icons.get(projectViewKey) ?? null}
        initial={initial}
        projectViewKey={projectViewKey}
        size={size}
        textStyle={styles.projectIconInitial}
      />
    </View>
  );
}

/** Leading project icon for the workspace header, gated by the Appearance layout toggle. */
export function WorkspaceHeaderProjectIcon({
  serverId,
  workspaceId,
  fallbackLabel,
}: {
  serverId: string;
  workspaceId?: string;
  fallbackLabel: string;
}) {
  const isCompact = useIsCompactFormFactor();
  const { settings } = useAppSettings();
  if (!settings.workspaceHeaderProjectIcon || !workspaceId) return null;
  return (
    <HeaderProjectIconContent
      serverId={serverId}
      workspaceId={workspaceId}
      fallbackLabel={fallbackLabel}
      size={isCompact ? COMPACT_HEADER_PROJECT_ICON_SIZE : HEADER_PROJECT_ICON_SIZE}
    />
  );
}

/**
 * Which project the workspace belongs to, and which machine it runs on.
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
  subtitle: string;
  isSubtitleDistinct: boolean;
  serverId: string;
}) {
  const isCompact = useIsCompactFormFactor();
  const hostBadge = useHostBadges({ enabled: isCompact }).get(serverId) ?? null;
  const showProject = isSubtitleDistinct || isCompact;
  if (!showProject && !hostBadge) {
    return null;
  }
  return (
    <View style={styles.row}>
      {showProject ? (
        <Text testID="workspace-header-subtitle" style={styles.project} numberOfLines={1}>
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
  project: {
    color: theme.colors.foregroundMuted,
    fontSize: {
      xs: theme.fontSize.sm,
      md: theme.fontSize.base,
    },
    flexShrink: 1,
    minWidth: 0,
  },
  separator: {
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 0,
  },
}));
