import type { ProjectIconProps } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { View } from "react-native";
import { ProjectIconView } from "@/components/project-icon-view";
import { queryClient } from "@/data/query-client";
import { createProjectIconTarget } from "@/projects/icon-target";
import { useProjectIcons } from "@/projects/icons";
import { createProjectViewKey } from "@/projects/workspace-structure";
import { useSessionStore } from "@/stores/session-store";
import { projectIconPlaceholderLabelFromDisplayName } from "@/utils/project-display-name";

const DEFAULT_SIZE = 16;
// The sidebar's 16px icon sets its initial at 9px.
const INITIAL_RATIO = 9 / 16;

/**
 * Plugin surfaces bring their own query client, so the icon query names the app's: plugins and
 * Paseo's sidebar then share one in-memory result and one persisted cache entry per icon revision.
 */
export function ProjectIcon({
  project,
  size = DEFAULT_SIZE,
  displayName,
  testID,
}: ProjectIconProps) {
  const descriptor = useSessionStore(
    (state) => state.sessions[project.hostId]?.projects.get(project.id) ?? null,
  );
  const projectViewKey = descriptor?.projectKey
    ? createProjectViewKey({ kind: "equivalence", projectKey: descriptor.projectKey })
    : createProjectViewKey({ kind: "placement", serverId: project.hostId, projectId: project.id });
  const targets = useMemo(() => {
    if (!descriptor) return [];
    const target = createProjectIconTarget({
      projectViewKey,
      placement: {
        serverId: project.hostId,
        projectId: project.id,
        iconWorkingDir: descriptor.projectRootPath,
        customIconRevision: descriptor.projectCustomIconRevision,
        iconRevision: descriptor.projectIconRevision,
      },
    });
    return target ? [target] : [];
  }, [descriptor, project.hostId, project.id, projectViewKey]);
  const icons = useProjectIcons({ projects: targets, queryClient });
  const name =
    displayName ?? descriptor?.projectCustomName ?? descriptor?.projectDisplayName ?? project.id;
  const initial = projectIconPlaceholderLabelFromDisplayName(name).charAt(0).toUpperCase();
  const textStyle = useMemo(() => ({ fontSize: Math.round(size * INITIAL_RATIO) }), [size]);

  return (
    <View testID={testID}>
      <ProjectIconView
        iconDataUri={icons.get(projectViewKey) ?? null}
        initial={initial}
        projectViewKey={projectViewKey}
        size={size}
        textStyle={textStyle}
      />
    </View>
  );
}
