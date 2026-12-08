import { useTranslation } from "react-i18next";
import React, { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import {
  sortSidebarProjects,
  useSidebarWorkspacesList,
  type SidebarProjectEntry,
  type SidebarWorkspaceEntry,
  type SidebarWorkspacesListResult,
} from "@/hooks/use-sidebar-workspaces-list";
import { useSidebarWorkspaceEntries } from "@/hooks/use-sidebar-workspace-entries";
import { usePinnedSidebarKeys, type PinnedSidebarGroups } from "@/hooks/use-sidebar-pins";
import { useAppSettings } from "@/hooks/use-settings";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";
import {
  hasActiveSidebarLabelFilter,
  isSidebarModelSort,
  useSidebarViewStore,
  type SidebarGroupMode,
  type SidebarWorkspaceSort,
} from "@/stores/sidebar-view-store";
import type { InboxSortKeys } from "@/hooks/sidebar-inbox-view-model";
import { useSidebarOrderStore } from "@/stores/sidebar-order-store";
import type { SidebarShortcutModel } from "@/utils/sidebar-shortcuts";
import { resolveRecentlyDoneTickMs } from "./display-preferences/recently-done";
import { useNowTick } from "@/hooks/use-now-tick";
import { buildSidebarProjection } from "./sidebar-projection";
import { resolveProjectSort } from "./sidebar-sort";
import type { SidebarProjectIconTarget } from "@/utils/sidebar-project-row-model";
import { filterWorkspacesByLabels, type SidebarWorkspaceGroup } from "./sidebar-labels";
import { filterWorkspacesByProjects, resolveActiveProjectFilters } from "./sidebar-project-filter";
import { resolveSidebarWorkspacePrimaryLabel } from "./sidebar-workspace-title";
import {
  hasAuthoritativeWorkspaceLabelCatalog,
  useWorkspaceLabelProjection,
} from "@/workspace-labels";

interface SidebarModel extends SidebarWorkspacesListResult {
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
  /**
   * Every project the sidebar could show, before any filter narrows it.
   *
   * `projects` is the FILTERED list. A surface that offers a filter picker must read this one, or
   * narrowing the filter deletes the rows that would undo it.
   */
  allProjects: SidebarProjectEntry[];
  /** The project filter as it is actually being applied — see `resolveActiveProjectFilters`. */
  resolvedProjectFilters: readonly string[];
  hasProjectsBeforeFilter: boolean;
  groupMode: SidebarGroupMode;
  workspaceGroups: SidebarWorkspaceGroup[];
  projectIconTargets: SidebarProjectIconTarget[];
  pinnedGroups: PinnedSidebarGroups;
  collapsedProjectKeys: ReadonlySet<string>;
  toggleProjectCollapsed: (projectViewKey: string) => void;
  shortcutModel: SidebarShortcutModel;
}

const SidebarModelContext = createContext<SidebarModel | null>(null);

const EMPTY_INBOX_SORT_KEYS: InboxSortKeys = {
  sort: "manual",
  labelByKey: new Map(),
  manualIndexByKey: new Map(),
};

/** The time a sort that moves projects orders by; null for sorts that read no time here. */
function sidebarSortTime(
  sort: SidebarWorkspaceSort,
): ((entry: SidebarWorkspaceEntry) => Date | null | undefined) | null {
  switch (sort) {
    case "activity":
      return (entry) => entry.activityAt;
    // Until you send something, a workspace counts from its creation, as T3 does.
    case "ownMessage":
      return (entry) => entry.lastOwnMessageAt ?? entry.createdAt;
    default:
      return null;
  }
}

export function SidebarModelProvider({
  active,
  keyboardNavigationActive = false,
  children,
}: {
  active?: boolean;
  keyboardNavigationActive?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const {
    settings: { workspaceTitleSource, sidebarRecentlyDoneWindowMinutes, sidebarSettleIdleProjects },
  } = useAppSettings();
  const modelActive = active !== false || keyboardNavigationActive;
  const list = useSidebarWorkspacesList({ enabled: modelActive });
  const showBackground = useSidebarViewStore((state) => state.showBackground);
  const groupMode = useSidebarViewStore((state) => state.groupMode);
  const workspaceSort = useSidebarViewStore((state) => state.workspaceSort);
  // Project and inbox grouping order by this; a stored sort they do not offer reads as Created.
  const projectSort = resolveProjectSort(workspaceSort);
  const labelFilter = useSidebarViewStore((state) => state.labelFilter);
  const projectFilters = useSidebarViewStore((state) => state.projectFilters);
  const reconcileLabelFilter = useSidebarViewStore((state) => state.reconcileLabelFilter);
  const { hosts: labelHosts } = useWorkspaceLabelProjection();
  const collapsedProjectKeys = useSidebarCollapsedSectionsStore(
    (state) => state.collapsedProjectKeys,
  );
  const collapsedWorkspaceGroupKeys = useSidebarCollapsedSectionsStore(
    (state) => state.collapsedWorkspaceGroupKeys,
  );
  const pinnedCollapsed = useSidebarCollapsedSectionsStore((state) => state.collapsedPinned);
  const workspacesCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.collapsedWorkspaces,
  );
  const pinnedWorkspaceOrder = useSidebarOrderStore((state) => state.pinnedWorkspaceOrder);
  const toggleProjectCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.toggleProjectCollapsed,
  );
  const availableLabelNames = useMemo(
    () => labelHosts.flatMap((host) => host.labels.map((label) => label.name)),
    [labelHosts],
  );
  const hasAuthoritativeLabelCatalog = hasAuthoritativeWorkspaceLabelCatalog(labelHosts);
  useEffect(() => {
    if (!hasAuthoritativeLabelCatalog) return;
    reconcileLabelFilter(availableLabelNames);
  }, [availableLabelNames, hasAuthoritativeLabelCatalog, reconcileLabelFilter]);
  const hasActiveLabelFilter = hasActiveSidebarLabelFilter(labelFilter);
  const resolvedProjectFilters = useMemo(
    () =>
      resolveActiveProjectFilters(
        projectFilters,
        new Set(list.projects.map((project) => project.viewKey)),
      ),
    [projectFilters, list.projects],
  );
  const hasActiveProjectFilter = resolvedProjectFilters.length > 0;
  // The project filter is deliberately absent from this gate. It reads `projectViewKey`, which
  // lives on the project and the placement, so it can narrow the project list without hydrating
  // anything; the label filter reads `labels`, which only exists on an entry. Hydration opens a
  // live session-store subscription over every workspace on every visible host, so widening this
  // for a filter that does not need it costs a retained-but-inactive sidebar real work.
  // Hardware keyboard navigation needs the same filtered targets while the sidebar is hidden.
  const needsWorkspaceEntries =
    groupMode !== "project" ||
    hasActiveLabelFilter ||
    isSidebarModelSort(projectSort) ||
    sidebarSettleIdleProjects;
  const workspaceEntriesByKey = useSidebarWorkspaceEntries(
    list.workspacePlacements,
    modelActive || needsWorkspaceEntries,
  );
  const filteredWorkspaceEntriesByKey = useMemo(() => {
    const byProject = filterWorkspacesByProjects({
      workspaces: [...workspaceEntriesByKey.values()],
      projectFilters: resolvedProjectFilters,
    });
    const filtered = filterWorkspacesByLabels({
      workspaces: byProject.filter((workspace) => showBackground || !workspace.background),
      ...labelFilter,
    });
    return new Map(filtered.map((workspace) => [workspace.workspaceKey, workspace]));
  }, [showBackground, labelFilter, resolvedProjectFilters, workspaceEntriesByKey]);
  const visibleWorkspaceKeys = useMemo(
    () => new Set(filteredWorkspaceEntriesByKey.keys()),
    [filteredWorkspaceEntriesByKey],
  );
  // The two filters prune differently on purpose. The project filter is a membership test on the
  // project itself, so a project you filtered TO survives even with no workspaces — it still owns
  // a header row you can create your first workspace under. The label filter can only ask about
  // workspaces, so a project it empties has nothing left to show.
  const filteredProjects = useMemo(() => {
    let projects = list.projects;
    if (hasActiveProjectFilter) {
      const included = new Set(resolvedProjectFilters);
      projects = projects.filter((project) => included.has(project.viewKey));
    }
    if (hasActiveLabelFilter || !showBackground) {
      projects = projects.flatMap((project) => {
        const workspaces = project.workspaces.filter((workspace) =>
          visibleWorkspaceKeys.has(workspace.workspaceKey),
        );
        return workspaces.length > 0 || (!hasActiveLabelFilter && project.workspaces.length === 0)
          ? [workspaces.length === project.workspaces.length ? project : { ...project, workspaces }]
          : [];
      });
    }
    return projects;
  }, [
    showBackground,
    hasActiveLabelFilter,
    hasActiveProjectFilter,
    resolvedProjectFilters,
    list.projects,
    visibleWorkspaceKeys,
  ]);
  // Only the active sort's keys are built; the other sorts read none of them.
  const labelByKey = useMemo(() => {
    const labels = new Map<string, string>();
    if (projectSort !== "name") return labels;
    for (const [workspaceKey, entry] of filteredWorkspaceEntriesByKey) {
      labels.set(
        workspaceKey,
        resolveSidebarWorkspacePrimaryLabel({ workspace: entry, workspaceTitleSource }),
      );
    }
    return labels;
  }, [filteredWorkspaceEntriesByKey, projectSort, workspaceTitleSource]);
  const sortedProjects = useMemo(() => {
    const timeByKey = new Map<string, number>();
    const timeOf = sidebarSortTime(projectSort);
    if (timeOf) {
      for (const [workspaceKey, entry] of filteredWorkspaceEntriesByKey) {
        // A pinned workspace shows in Pinned, not under its project, so it cannot move it.
        if (!entry.pinnedAt) timeByKey.set(workspaceKey, timeOf(entry)?.getTime() ?? 0);
      }
    }
    return sortSidebarProjects({
      projects: filteredProjects,
      workspaceSort: projectSort,
      labelByKey,
      timeByKey,
    });
  }, [filteredProjects, projectSort, filteredWorkspaceEntriesByKey, labelByKey]);
  const inboxSortKeys = useMemo(() => {
    if (groupMode !== "inbox") return EMPTY_INBOX_SORT_KEYS;
    const manualIndexByKey = new Map<string, number>();
    if (projectSort === "manual") {
      for (const project of sortedProjects) {
        for (const workspace of project.workspaces) {
          manualIndexByKey.set(workspace.workspaceKey, manualIndexByKey.size);
        }
      }
    }
    return { sort: projectSort, labelByKey, manualIndexByKey };
  }, [groupMode, labelByKey, sortedProjects, projectSort]);
  const pinnedKeys = usePinnedSidebarKeys(sortedProjects);
  // Only status mode draws the group, so project mode schedules no timer and re-groups nothing.
  const windowMs = sidebarRecentlyDoneWindowMinutes * 60_000;
  const tickIntervalMs = resolveRecentlyDoneTickMs(windowMs);
  const isStatusMode = groupMode === "status";
  const now = useNowTick(isStatusMode ? tickIntervalMs : null);
  const recentlyDoneSince = isStatusMode && windowMs > 0 ? now - windowMs : null;
  const projectionInput = useMemo(
    () => ({
      projects: sortedProjects,
      pinnedKeys,
      pinnedWorkspaceOrder,
      workspaceEntriesByKey: filteredWorkspaceEntriesByKey,
      projectNamesByViewKey: list.projectNamesByViewKey,
      groupMode,
      settleIdleProjects: sidebarSettleIdleProjects,
      recentlyDoneSince,
      inboxSortKeys,
      workspaceSort,
      workspaceSortSupported: list.workspaceSortSupported,
      pinnedCollapsed,
      workspacesCollapsed,
      collapsedProjectKeys,
      collapsedWorkspaceGroupKeys,
      t,
    }),
    [
      collapsedProjectKeys,
      collapsedWorkspaceGroupKeys,
      groupMode,
      sidebarSettleIdleProjects,
      inboxSortKeys,
      workspaceSort,
      list.workspaceSortSupported,
      list.projectNamesByViewKey,
      sortedProjects,
      pinnedCollapsed,
      workspacesCollapsed,
      pinnedKeys,
      pinnedWorkspaceOrder,
      recentlyDoneSince,
      filteredWorkspaceEntriesByKey,
      t,
    ],
  );
  const projection = useMemo(() => buildSidebarProjection(projectionInput), [projectionInput]);
  const value = useMemo(
    () => ({
      ...list,
      projects: sortedProjects,
      allProjects: list.projects,
      resolvedProjectFilters,
      hasProjectsBeforeFilter: list.projects.length > 0,
      workspaceEntriesByKey: filteredWorkspaceEntriesByKey,
      groupMode,
      workspaceGroups: projection.workspaceGroups,
      projectIconTargets: projection.projectIconTargets,
      pinnedGroups: projection.pinnedGroups,
      collapsedProjectKeys,
      toggleProjectCollapsed,
      shortcutModel: projection.shortcutModel,
    }),
    [
      resolvedProjectFilters,
      collapsedProjectKeys,
      groupMode,
      list,
      sortedProjects,
      projection,
      toggleProjectCollapsed,
      filteredWorkspaceEntriesByKey,
    ],
  );

  return <SidebarModelContext.Provider value={value}>{children}</SidebarModelContext.Provider>;
}

export function useSidebarModel(): SidebarModel {
  const model = useContext(SidebarModelContext);
  if (!model) throw new Error("SidebarModelProvider is required");
  return model;
}
