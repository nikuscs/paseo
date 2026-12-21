import { useTranslation } from "react-i18next";
import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  sortSidebarProjects,
  useSidebarWorkspacesList,
  type SidebarProjectEntry,
  type SidebarWorkspaceEntry,
  type SidebarWorkspacePlacement,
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
  type SidebarLabelFilter,
  type SidebarWorkspaceSort,
} from "@/stores/sidebar-view-store";
import type { InboxSortKeys } from "@/hooks/sidebar-inbox-view-model";
import { useSidebarOrderStore } from "@/stores/sidebar-order-store";
import type { SidebarShortcutModel } from "@/utils/sidebar-shortcuts";
import { resolveRecentlyDoneTickMs } from "./display-preferences/recently-done";
import { useNowTick } from "@/hooks/use-now-tick";
import {
  buildSidebarShortcutModel,
  buildSidebarStructuralProjection,
  buildSidebarWorkspaceGroups,
} from "./sidebar-projection";
import { resolveProjectSort } from "./sidebar-sort";
import type { SidebarProjectIconTarget } from "@/utils/sidebar-project-row-model";
import {
  filterWorkspacesByLabels,
  resolveActiveLabelFilter,
  type SidebarWorkspaceGroup,
} from "./sidebar-labels";
import { filterWorkspacesByProjects, resolveActiveProjectFilters } from "./sidebar-project-filter";
import { resolveSidebarWorkspacePrimaryLabel } from "./sidebar-workspace-title";
import { useWorkspaceLabelProjection } from "@/workspace-labels";

const EMPTY_WORKSPACE_ENTRIES: ReadonlyMap<string, SidebarWorkspaceEntry> = new Map();
const EMPTY_PLACEMENTS: SidebarWorkspacePlacement[] = [];
const useIsomorphicLayoutEffect = typeof document !== "undefined" ? useLayoutEffect : useEffect;

export interface SidebarEntriesStore {
  getSnapshot: () => ReadonlyMap<string, SidebarWorkspaceEntry>;
  getEntry: (workspaceKey: string) => SidebarWorkspaceEntry | undefined;
  subscribeKeys: (keys: readonly string[], listener: () => void) => () => void;
  subscribeAll: (listener: () => void) => () => void;
}

class SidebarEntriesStoreController implements SidebarEntriesStore {
  private snapshot: ReadonlyMap<string, SidebarWorkspaceEntry>;
  private readonly allListeners = new Set<() => void>();
  private readonly keyListeners = new Map<string, Set<() => void>>();

  constructor(initialSnapshot: ReadonlyMap<string, SidebarWorkspaceEntry>) {
    this.snapshot = initialSnapshot;
  }

  getSnapshot = () => this.snapshot;

  getEntry = (workspaceKey: string) => this.snapshot.get(workspaceKey);

  subscribeAll = (listener: () => void) => {
    this.allListeners.add(listener);
    return () => {
      this.allListeners.delete(listener);
    };
  };

  subscribeKeys = (keys: readonly string[], listener: () => void) => {
    for (const key of keys) {
      let listeners = this.keyListeners.get(key);
      if (!listeners) {
        listeners = new Set();
        this.keyListeners.set(key, listeners);
      }
      listeners.add(listener);
    }
    return () => {
      for (const key of keys) {
        const listeners = this.keyListeners.get(key);
        if (!listeners) continue;
        listeners.delete(listener);
        if (listeners.size === 0) {
          this.keyListeners.delete(key);
        }
      }
    };
  };

  publish(nextSnapshot: ReadonlyMap<string, SidebarWorkspaceEntry>): void {
    const prevSnapshot = this.snapshot;
    if (prevSnapshot === nextSnapshot) return;
    this.snapshot = nextSnapshot;

    for (const listener of this.allListeners) {
      listener();
    }

    if (this.keyListeners.size === 0) return;
    const notified = new Set<() => void>();
    for (const [key, listeners] of this.keyListeners) {
      if (prevSnapshot.get(key) === nextSnapshot.get(key)) continue;
      for (const listener of listeners) {
        if (!notified.has(listener)) {
          notified.add(listener);
          listener();
        }
      }
    }
  }
}

function areStringSetsEqual(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false;
  for (const key of left) {
    if (!right.has(key)) return false;
  }
  return true;
}

export interface SidebarDisplayModel {
  /**
   * Every project the sidebar could show, before any filter narrows it.
   *
   * `projects` is the FILTERED list. A surface that offers a filter picker must read this one, or
   * narrowing the filter deletes the rows that would undo it.
   */
  allProjects: SidebarProjectEntry[];
  /** The project filter as it is actually being applied — see `resolveActiveProjectFilters`. */
  resolvedProjectFilters: readonly string[];
  /** The label filter as it is actually being applied — see `resolveActiveLabelFilter`. */
  resolvedLabelFilter: SidebarLabelFilter;
  workspaceSortSupported: boolean;
  /** False when no host records the time of your last message. */
  ownMessageSortSupported: boolean;
  /** The groups Collapse all folds: on screen, not docked, and drawn with a header. */
  collapsibleWorkspaceGroupKeys: readonly string[];
}

export interface SidebarListModel extends SidebarWorkspacesListResult {
  entriesStore: SidebarEntriesStore;
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
  allProjects: SidebarProjectEntry[];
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

interface SidebarModel {
  shortcutModel: SidebarShortcutModel;
}

const SidebarModelContext = createContext<SidebarModel | null>(null);
const SidebarDisplayModelContext = createContext<SidebarDisplayModel | null>(null);
const SidebarListModelContext = createContext<SidebarListModel | null>(null);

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
  const labelProjection = useWorkspaceLabelProjection();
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
    hasActiveSidebarLabelFilter(labelFilter) ||
    isSidebarModelSort(projectSort) ||
    sidebarSettleIdleProjects;
  const workspaceEntriesByKey = useSidebarWorkspaceEntries(
    list.workspacePlacements,
    modelActive || needsWorkspaceEntries,
  );
  // Saved label keys stay saved while a host that defines them is still loading; a key no loaded
  // catalog defines and no workspace carries is ignored here instead of deleted.
  const resolvedLabelFilter = useMemo(
    () =>
      resolveActiveLabelFilter({
        filter: labelFilter,
        projection: labelProjection,
        workspaces: workspaceEntriesByKey.values(),
      }),
    [labelFilter, labelProjection, workspaceEntriesByKey],
  );
  const hasActiveLabelFilter = hasActiveSidebarLabelFilter(resolvedLabelFilter);
  const filteredWorkspaceEntriesByKey = useMemo(() => {
    const byProject = filterWorkspacesByProjects({
      workspaces: [...workspaceEntriesByKey.values()],
      projectFilters: resolvedProjectFilters,
    });
    const filtered = filterWorkspacesByLabels({
      workspaces: byProject.filter((workspace) => showBackground || !workspace.background),
      ...resolvedLabelFilter,
    });
    return new Map(filtered.map((workspace) => [workspace.workspaceKey, workspace]));
  }, [showBackground, resolvedLabelFilter, resolvedProjectFilters, workspaceEntriesByKey]);
  const visibleWorkspaceKeysRef = useRef<Set<string>>(new Set());
  const visibleWorkspaceKeys = useMemo(() => {
    const next = new Set(filteredWorkspaceEntriesByKey.keys());
    if (areStringSetsEqual(visibleWorkspaceKeysRef.current, next)) {
      return visibleWorkspaceKeysRef.current;
    }
    visibleWorkspaceKeysRef.current = next;
    return next;
  }, [filteredWorkspaceEntriesByKey]);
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
  // A project filter names projects, and a workspace with no project is in none of them.
  const filteredUnownedWorkspaces = useMemo(() => {
    if (hasActiveProjectFilter) {
      return EMPTY_PLACEMENTS;
    }
    if (!hasActiveLabelFilter && showBackground) {
      return list.unownedWorkspaces;
    }
    const workspaces = list.unownedWorkspaces.filter((workspace) =>
      visibleWorkspaceKeys.has(workspace.workspaceKey),
    );
    return workspaces.length === list.unownedWorkspaces.length
      ? list.unownedWorkspaces
      : workspaces;
  }, [
    hasActiveLabelFilter,
    hasActiveProjectFilter,
    list.unownedWorkspaces,
    showBackground,
    visibleWorkspaceKeys,
  ]);
  const pinnable = useMemo(
    () => ({ projects: sortedProjects, unownedWorkspaces: filteredUnownedWorkspaces }),
    [sortedProjects, filteredUnownedWorkspaces],
  );
  const pinnedKeys = usePinnedSidebarKeys(pinnable, { enabled: modelActive });
  // Only status mode draws the group, so project mode schedules no timer and re-groups nothing.
  const windowMs = sidebarRecentlyDoneWindowMinutes * 60_000;
  const tickIntervalMs = resolveRecentlyDoneTickMs(windowMs);
  const isStatusMode = groupMode === "status";
  const now = useNowTick(isStatusMode ? tickIntervalMs : null);
  const recentlyDoneSince = isStatusMode && windowMs > 0 ? now - windowMs : null;
  const structuralProjection = useMemo(
    () =>
      buildSidebarStructuralProjection({
        ...pinnable,
        pinnedKeys,
        pinnedWorkspaceOrder,
      }),
    [pinnable, pinnedKeys, pinnedWorkspaceOrder],
  );
  // Project mode renders rows from structural placements and reads entries per block/row, so
  // status updates must not rebuild workspaceGroups or shortcutModel in project mode. Settling
  // idle projects reads every project's entries, so project mode keeps them while it is on.
  const dynamicEntriesByKey =
    groupMode === "project" && !sidebarSettleIdleProjects
      ? EMPTY_WORKSPACE_ENTRIES
      : filteredWorkspaceEntriesByKey;
  const workspaceGroups = useMemo(
    () =>
      buildSidebarWorkspaceGroups({
        groupMode,
        pinnedKeys,
        workspaceEntriesByKey: dynamicEntriesByKey,
        projectNamesByViewKey: list.projectNamesByViewKey,
        recentlyDoneSince,
        inboxSortKeys,
        workspaceSort,
        workspaceSortSupported: list.workspaceSortSupported,
        t,
      }),
    [
      dynamicEntriesByKey,
      groupMode,
      inboxSortKeys,
      list.projectNamesByViewKey,
      list.workspaceSortSupported,
      pinnedKeys,
      recentlyDoneSince,
      t,
      workspaceSort,
    ],
  );
  const shortcutModel = useMemo(
    () =>
      buildSidebarShortcutModel({
        groupMode,
        pinnedGroups: structuralProjection.pinnedGroups,
        workspaceGroups,
        workspaceEntriesByKey: dynamicEntriesByKey,
        settleIdleProjects: sidebarSettleIdleProjects,
        pinnedCollapsed,
        workspacesCollapsed,
        collapsedProjectKeys,
        collapsedWorkspaceGroupKeys,
      }),
    [
      collapsedProjectKeys,
      collapsedWorkspaceGroupKeys,
      dynamicEntriesByKey,
      groupMode,
      pinnedCollapsed,
      sidebarSettleIdleProjects,
      structuralProjection.pinnedGroups,
      workspaceGroups,
      workspacesCollapsed,
    ],
  );
  const entriesStoreRef = useRef<SidebarEntriesStoreController | null>(null);
  if (!entriesStoreRef.current) {
    entriesStoreRef.current = new SidebarEntriesStoreController(filteredWorkspaceEntriesByKey);
  }
  const entriesStore = entriesStoreRef.current;
  useIsomorphicLayoutEffect(() => {
    entriesStore.publish(filteredWorkspaceEntriesByKey);
  }, [entriesStore, filteredWorkspaceEntriesByKey]);

  // Kept stable while the keys hold, so row updates do not re-render the display menu.
  const collapsibleWorkspaceGroupKeysRef = useRef<readonly string[]>([]);
  const collapsibleWorkspaceGroupKeys = useMemo(() => {
    const next = workspaceGroups
      .filter((group) => !group.docked && group.header.kind !== "none")
      .map((group) => group.key);
    const previous = collapsibleWorkspaceGroupKeysRef.current;
    if (next.length === previous.length && next.every((key, index) => key === previous[index])) {
      return previous;
    }
    collapsibleWorkspaceGroupKeysRef.current = next;
    return next;
  }, [workspaceGroups]);
  const displayValue = useMemo<SidebarDisplayModel>(
    () => ({
      allProjects: list.projects,
      resolvedProjectFilters,
      resolvedLabelFilter,
      workspaceSortSupported: list.workspaceSortSupported,
      ownMessageSortSupported: list.ownMessageSortSupported,
      collapsibleWorkspaceGroupKeys,
    }),
    [
      collapsibleWorkspaceGroupKeys,
      list.ownMessageSortSupported,
      list.projects,
      list.workspaceSortSupported,
      resolvedLabelFilter,
      resolvedProjectFilters,
    ],
  );
  const listValue = useMemo<SidebarListModel>(
    () => ({
      ...list,
      entriesStore,
      workspaceEntriesByKey: dynamicEntriesByKey,
      projects: sortedProjects,
      unownedWorkspaces: filteredUnownedWorkspaces,
      allProjects: list.projects,
      resolvedProjectFilters,
      hasProjectsBeforeFilter: list.projects.length > 0 || list.unownedWorkspaces.length > 0,
      groupMode,
      workspaceGroups,
      projectIconTargets: structuralProjection.projectIconTargets,
      pinnedGroups: structuralProjection.pinnedGroups,
      collapsedProjectKeys,
      toggleProjectCollapsed,
      shortcutModel,
    }),
    [
      collapsedProjectKeys,
      dynamicEntriesByKey,
      entriesStore,
      filteredUnownedWorkspaces,
      groupMode,
      list,
      resolvedProjectFilters,
      sortedProjects,
      shortcutModel,
      structuralProjection,
      toggleProjectCollapsed,
      workspaceGroups,
    ],
  );
  const value = useMemo<SidebarModel>(
    () => ({
      shortcutModel,
    }),
    [shortcutModel],
  );

  return (
    <SidebarModelContext.Provider value={value}>
      <SidebarDisplayModelContext.Provider value={displayValue}>
        <SidebarListModelContext.Provider value={listValue}>
          {children}
        </SidebarListModelContext.Provider>
      </SidebarDisplayModelContext.Provider>
    </SidebarModelContext.Provider>
  );
}

export function useSidebarModel(): SidebarModel {
  const model = useContext(SidebarModelContext);
  if (!model) throw new Error("SidebarModelProvider is required");
  return model;
}

export function useSidebarDisplayModel(): SidebarDisplayModel {
  const model = useContext(SidebarDisplayModelContext);
  if (!model) throw new Error("SidebarModelProvider is required");
  return model;
}

export function useSidebarListModel(): SidebarListModel {
  const model = useContext(SidebarListModelContext);
  if (!model) throw new Error("SidebarModelProvider is required");
  return model;
}

export function useSidebarEntriesMap(
  entriesStore: SidebarEntriesStore,
): ReadonlyMap<string, SidebarWorkspaceEntry> {
  return useSyncExternalStore(
    entriesStore.subscribeAll,
    entriesStore.getSnapshot,
    entriesStore.getSnapshot,
  );
}
