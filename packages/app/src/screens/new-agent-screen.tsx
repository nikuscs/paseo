import { useCallback, useMemo, useRef, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { TitlebarDragRegion } from "@/components/desktop/titlebar-drag-region";
import { MenuHeader } from "@/components/headers/menu-header";
import { HostPicker } from "@/components/hosts/host-picker";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboboxOption, type ComboboxProps } from "@/components/ui/combobox";
import { ComposerDock } from "@/composer/dock";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useAddHost } from "@/hosts/add-host";
import { HostStatusIcon } from "@/hosts/host-status-icon";
import { useOpenAddProject } from "@/hooks/use-open-add-project";
import { useSidebarWorkspaceEntries } from "@/hooks/use-sidebar-workspace-entries";
import { useSidebarWorkspacesList } from "@/hooks/use-sidebar-workspaces-list";
import { useProjectIcons } from "@/projects/icons";
import {
  navigateToWorkspace,
  useLastWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { useWorkspaceSummaries } from "@/stores/session-store-hooks";
import { shortenPath } from "@/utils/shorten-path";
import { useNewWorkspaceInitialContext } from "./new-workspace-screen";
import {
  FieldTrigger,
  type FieldTriggerInteractionState,
  type FieldTriggerVariant,
} from "./new-workspace/form/field-trigger";
import { existingWorktreeIcon, folderIcon, ProjectIcon } from "./new-workspace/form/icons";
import { AddProjectOption, ProjectOption, WorkspaceOption } from "./new-workspace/form/options";
import { buildNewWorkspaceProjectIconTargets } from "./new-workspace/project-icon-targets";
import { useNewWorkspaceProjectPicker } from "./new-workspace/project-picker";

type RenderOption = NonNullable<ComboboxProps["renderOption"]>;

/** The draft id `prepareWorkspaceTab` replaces with a fresh one: a new agent tab. */
const NEW_AGENT_TAB_TARGET = { kind: "draft", draftId: "new" } as const;

function hostOptionTestID(serverId: string): string {
  return `new-agent-host-picker-option-${serverId}`;
}

/** A Combobox's open state and the trigger it anchors to. */
function usePickerState() {
  const anchorRef = useRef<View>(null);
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  return { anchorRef, isOpen, setIsOpen, open };
}

function projectTriggerLabel(project: { projectName: string } | null): string {
  return project?.projectName ?? "Choose project";
}

const NEW_AGENT_NO_PROJECT = {
  supported: false,
  requested: false,
  projectsLoaded: false,
  label: "",
};

/**
 * Picks a project's workspace and opens a new agent tab in it, as the workspace's New agent action
 * does. Host and project start on the last workspace's, and so does the workspace.
 */
export function NewAgentScreen(): ReactElement {
  const { t } = useTranslation();
  const isCompact = useIsCompactFormFactor();
  const variant: FieldTriggerVariant = isCompact ? "field" : "badge";
  const {
    allHosts,
    selectedServerId,
    hostPickerOpen,
    handleSelectHost,
    handleHostPickerOpenChange,
    openHostPicker,
    projects,
    lastActiveProject,
  } = useNewWorkspaceInitialContext({ serverId: "" });
  const projectPicker = useNewWorkspaceProjectPicker({
    selectedServerId,
    projects,
    routeProject: null,
    routeProjectContextViewKey: null,
    lastActiveProject,
    allowAllProjects: true,
    // A new agent opens in an existing workspace, so the picker offers projects only.
    noProject: NEW_AGENT_NO_PROJECT,
  });
  const { selectedProject } = projectPicker;
  const projectIconTargets = useMemo(
    () => buildNewWorkspaceProjectIconTargets(projects, selectedServerId),
    [projects, selectedServerId],
  );
  const iconDataByProjectViewKey = useProjectIcons({ projects: projectIconTargets });
  const openAddProject = useOpenAddProject();
  const handleAddHost = useAddHost();
  const hostAnchorRef = useRef<View | null>(null);
  const project = usePickerState();
  const workspace = usePickerState();

  const workspaceIds = useMemo(() => {
    const prefix = `${selectedServerId}:`;
    return (selectedProject?.workspaceKeys ?? []).flatMap((key) =>
      key.startsWith(prefix) ? [key.slice(prefix.length)] : [],
    );
  }, [selectedProject, selectedServerId]);
  const workspaces = useWorkspaceSummaries(selectedServerId, workspaceIds);
  const workspaceOptions = useMemo<ComboboxOption[]>(
    () =>
      workspaces.map((summary) => ({
        id: summary.id,
        label: summary.name,
        description: shortenPath(summary.directory),
      })),
    [workspaces],
  );

  // The picker draws each workspace as the sidebar does, so it reads the sidebar's entries, and
  // only while it is open: they subscribe to every workspace on the host.
  const hostFilters = useMemo(() => [selectedServerId], [selectedServerId]);
  const { workspacePlacements } = useSidebarWorkspacesList({
    hostFilters,
    enabled: workspace.isOpen,
  });
  const projectPlacements = useMemo(() => {
    const listed = new Set(workspaceIds);
    return workspacePlacements.filter(
      (placement) => placement.serverId === selectedServerId && listed.has(placement.workspaceId),
    );
  }, [selectedServerId, workspaceIds, workspacePlacements]);
  const workspaceEntries = useSidebarWorkspaceEntries(projectPlacements, workspace.isOpen);
  const renderWorkspaceOption = useCallback<RenderOption>(
    (row) => (
      <WorkspaceOption
        {...row}
        workspace={workspaceEntries.get(`${selectedServerId}:${row.option.id}`)}
      />
    ),
    [selectedServerId, workspaceEntries],
  );

  // A pick stands while its workspace is listed; otherwise the last workspace, when listed.
  const lastWorkspace = useLastWorkspaceSelection();
  const [pickedWorkspaceId, setPickedWorkspaceId] = useState<string | null>(null);
  const isListed = (id: string | null | undefined) =>
    Boolean(id) && workspaces.some((summary) => summary.id === id);
  let selectedWorkspaceId: string | null = null;
  if (isListed(pickedWorkspaceId)) selectedWorkspaceId = pickedWorkspaceId;
  else if (lastWorkspace?.serverId === selectedServerId && isListed(lastWorkspace.workspaceId)) {
    selectedWorkspaceId = lastWorkspace.workspaceId;
  }
  const selectedWorkspace = workspaces.find((summary) => summary.id === selectedWorkspaceId);
  // The field names the workspace by its branch; a title that says something else follows it.
  const workspaceTitleDetail =
    selectedWorkspace?.branch &&
    selectedWorkspace.name.toLowerCase() !== selectedWorkspace.branch.toLowerCase()
      ? selectedWorkspace.name
      : undefined;

  const { setIsOpen: setProjectOpen } = project;
  const handleSelectProject = useCallback(
    (id: string) => {
      projectPicker.handleSelectProjectOption(id);
      setProjectOpen(false);
    },
    [projectPicker, setProjectOpen],
  );
  const handleAddProject = useCallback(() => {
    setProjectOpen(false);
    openAddProject(selectedServerId);
  }, [openAddProject, selectedServerId, setProjectOpen]);
  const { setIsOpen: setWorkspaceOpen } = workspace;
  const handleSelectWorkspace = useCallback(
    (id: string) => {
      setPickedWorkspaceId(id);
      setWorkspaceOpen(false);
    },
    [setWorkspaceOpen],
  );
  const handleOpen = useCallback(() => {
    if (!selectedWorkspaceId) return;
    navigateToWorkspace({
      serverId: selectedServerId,
      workspaceId: selectedWorkspaceId,
      target: NEW_AGENT_TAB_TARGET,
    });
  }, [selectedServerId, selectedWorkspaceId]);

  const { projectByOptionId } = projectPicker;
  const renderProjectOption = useCallback<RenderOption>(
    (row) => {
      const item = projectByOptionId.get(row.option.id);
      return (
        <ProjectOption
          {...row}
          project={item}
          iconDataUri={item ? (iconDataByProjectViewKey.get(item.viewKey) ?? null) : null}
          selectedServerId={selectedServerId}
          disabled={!item}
        />
      );
    },
    [iconDataByProjectViewKey, projectByOptionId, selectedServerId],
  );
  const projectFooter = useMemo(
    () => <AddProjectOption onPress={handleAddProject} />,
    [handleAddProject],
  );
  const hostIcon = useCallback(
    ({ backdrop }: FieldTriggerInteractionState) => (
      <HostStatusIcon serverId={selectedServerId} size="sm" backdrop={backdrop} />
    ),
    [selectedServerId],
  );

  const selectedProjectIconUri = selectedProject
    ? (iconDataByProjectViewKey.get(selectedProject.viewKey) ?? null)
    : null;
  const projectIcon = useMemo(
    () =>
      selectedProject ? (
        <ProjectIcon
          projectViewKey={selectedProject.viewKey}
          projectName={selectedProject.projectName}
          iconDataUri={selectedProjectIconUri}
        />
      ) : (
        folderIcon
      ),
    [selectedProject, selectedProjectIconUri],
  );

  const projectField = (
    <FieldTrigger
      ref={project.anchorRef}
      variant={variant}
      label={t("newWorkspace.fields.project")}
      tooltip={t("newWorkspace.tooltips.project")}
      icon={projectIcon}
      value={projectTriggerLabel(selectedProject)}
      onPress={project.open}
      testID="new-agent-project-picker-trigger"
    />
  );
  const hostField = (
    <HostPicker
      hosts={allHosts}
      value={selectedServerId}
      onSelect={handleSelectHost}
      open={hostPickerOpen}
      onOpenChange={handleHostPickerOpenChange}
      anchorRef={hostAnchorRef}
      includeAddHost
      onAddHost={handleAddHost}
      searchable={false}
      title={t("newWorkspace.fields.host")}
      desktopPlacement="bottom-start"
      desktopMinWidth={320}
      hostOptionTestID={hostOptionTestID}
    >
      <FieldTrigger
        ref={hostAnchorRef}
        variant={variant}
        label={t("newWorkspace.fields.host")}
        tooltip={t("newWorkspace.tooltips.host")}
        icon={hostIcon}
        value={allHosts.find((host) => host.serverId === selectedServerId)?.label ?? "Host"}
        onPress={openHostPicker}
        testID="new-agent-host-picker-trigger"
      />
    </HostPicker>
  );
  const workspaceField = (
    <FieldTrigger
      ref={workspace.anchorRef}
      variant={variant}
      label={t("newAgent.workspace")}
      tooltip={t("newAgent.workspaceTooltip")}
      icon={existingWorktreeIcon}
      value={
        selectedWorkspace
          ? (selectedWorkspace.branch ?? selectedWorkspace.name)
          : t("newAgent.workspaceTooltip")
      }
      detail={workspaceTitleDetail}
      onPress={workspace.open}
      disabled={!selectedProject}
      testID="new-agent-workspace-picker-trigger"
    />
  );
  const pickers = (
    <>
      <Combobox
        options={projectPicker.projectPickerOptions}
        value={projectPicker.selectedProjectOptionId}
        onSelect={handleSelectProject}
        searchable
        searchPlaceholder="Search projects"
        title={t("newWorkspace.fields.project")}
        open={project.isOpen}
        onOpenChange={project.setIsOpen}
        desktopPlacement="bottom-start"
        desktopMinWidth={360}
        anchorRef={project.anchorRef}
        emptyText="No projects available."
        renderOption={renderProjectOption}
        footer={projectFooter}
      />
      <Combobox
        options={workspaceOptions}
        value={selectedWorkspaceId ?? ""}
        onSelect={handleSelectWorkspace}
        searchable
        searchPlaceholder={t("newAgent.searchWorkspaces")}
        title={t("newAgent.workspace")}
        open={workspace.isOpen}
        onOpenChange={workspace.setIsOpen}
        desktopPlacement="bottom-start"
        desktopMinWidth={360}
        anchorRef={workspace.anchorRef}
        emptyText={t("newAgent.noWorkspaces")}
        renderOption={renderWorkspaceOption}
      />
    </>
  );
  const fields = isCompact ? (
    <View style={styles.compactStack}>
      <View style={styles.compactSpace} pointerEvents="none" />
      {projectField}
      {hostField}
      {workspaceField}
      {pickers}
    </View>
  ) : (
    <>
      <View style={styles.titleContainer} pointerEvents="none">
        <Text style={styles.title}>{t("workspace.tabs.actions.newAgent")}</Text>
      </View>
      <View style={styles.desktopRow} pointerEvents="box-none">
        <View style={styles.desktopControl}>{projectField}</View>
        <View style={styles.desktopControl}>{hostField}</View>
        <View style={styles.desktopControl}>{workspaceField}</View>
        {pickers}
      </View>
    </>
  );

  return (
    <View style={styles.container}>
      <MenuHeader borderless />
      <View style={styles.content}>
        <TitlebarDragRegion />
        <ComposerDock centered={!isCompact}>
          {fields}
          <View style={isCompact ? styles.compactActions : styles.desktopActions}>
            <Button
              variant="default"
              onPress={handleOpen}
              disabled={!selectedWorkspaceId}
              style={isCompact ? styles.compactButton : undefined}
              testID="new-agent-open"
            >
              {t("newAgent.open")}
            </Button>
          </View>
        </ComposerDock>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surface0,
    userSelect: "none",
  },
  content: {
    position: "relative",
    flex: 1,
  },
  titleContainer: {
    marginBottom: theme.spacing[8],
    paddingLeft: theme.spacing[6],
    paddingRight: theme.spacing[4],
  },
  title: {
    fontSize: theme.fontSize["2xl"],
    fontWeight: theme.fontWeight.normal,
    color: theme.colors.foreground,
  },
  desktopRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: theme.spacing[4],
    paddingHorizontal: theme.spacing[4],
    gap: theme.spacing[2],
  },
  desktopControl: {
    minWidth: 0,
    flexShrink: 1,
  },
  desktopActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    paddingHorizontal: theme.spacing[4],
  },
  compactSpace: {
    flex: 1,
  },
  compactStack: {
    flex: 1,
    marginBottom: theme.spacing[4],
    paddingHorizontal: theme.spacing[4],
    gap: theme.spacing[2],
  },
  compactActions: {
    paddingHorizontal: theme.spacing[4],
  },
  compactButton: {
    width: "100%",
  },
}));
