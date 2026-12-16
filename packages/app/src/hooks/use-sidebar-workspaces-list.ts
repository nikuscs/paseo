import { useHostFeatureAvailabilityMap } from "@/runtime/host-features";
import { useCallback, useEffect, useMemo } from "react";
import { useStoreWithEqualityFn } from "zustand/traditional";
import { useCreateFlowStore } from "@/stores/create-flow-store";
import { useSessionStore } from "@/stores/session-store";
import { workspaceEqualityFns } from "@/stores/session-store-hooks/selectors";
import {
  useSettledCachedDirectoryServerIds,
  useWorkspaceDirectoryServerIds,
  useWorkspaceStructure,
} from "@/stores/session-store-hooks";
import { getHostRuntimeStore, useHostRegistryLoaded, useHosts } from "@/runtime/host-runtime";
import { resolveProjectSort } from "@/components/sidebar/sidebar-sort";
import { useSidebarOrderStore } from "@/stores/sidebar-order-store";
import { isSidebarModelSort, useSidebarViewStore } from "@/stores/sidebar-view-store";
import {
  createSidebarWorkspacePlacementSelector,
  computeSidebarOrderUpdates,
  deriveProjectStatusBucket,
  deriveSidebarLoadingState,
  type ProjectStatusSession,
  type SidebarProjectEntry,
  type SidebarWorkspacePlacement,
} from "./sidebar-workspaces-view-model";
import type { SidebarStateBucket } from "@/utils/sidebar-agent-state";

export {
  appendMissingOrderKeys,
  applyStoredOrdering,
  buildSidebarProjectsFromHostProjects,
  buildSidebarProjectsFromStructure,
  createSidebarWorkspaceEntry,
  buildSidebarWorkspacePlacementModel,
  computeSidebarOrderUpdates,
  deriveProjectStatusBucket,
  deriveSidebarLoadingState,
  sortSidebarProjects,
  type SidebarLoadingState,
  type SidebarOrderUpdates,
  type SidebarPlacementStructure,
  type SidebarStatusWorkspacePlacement,
  type SidebarWorkspacePlacement,
  type SidebarWorkspacePlacementModel,
  type SidebarProjectEntry,
  type SidebarStateBucket,
  type SidebarWorkspaceEntry,
} from "./sidebar-workspaces-view-model";

/**
 * Aggregate status for a project's workspaces, for the collapsed project row.
 *
 * `SidebarProjectEntry` is structural — it carries workspace identity but no status — and
 * `ProjectBlock` is memoized on that stable reference, so the row can't learn about a
 * child's status without its own subscription. Returns a primitive, so status churn in a
 * project only re-renders the row when the aggregate actually moves.
 *
 * Pass `enabled: false` while the project is expanded: the child rows show their own dots
 * and the selector is pure cost.
 */
export function useSidebarProjectStatusBucket(input: {
  workspaces: readonly SidebarWorkspacePlacement[];
  enabled: boolean;
}): SidebarStateBucket | null {
  const { workspaces, enabled } = input;
  const pendingCreateAttempts = useStoreWithEqualityFn(
    useCreateFlowStore,
    (state) => state.pendingByDraftId,
    workspaceEqualityFns.deep,
  );

  const selector = useCallback(
    (state: { sessions: Record<string, ProjectStatusSession | undefined> }) => {
      if (!enabled) return null;
      return deriveProjectStatusBucket({
        workspaces,
        sessions: state.sessions,
        pendingCreateAttempts,
      });
    },
    [enabled, pendingCreateAttempts, workspaces],
  );

  return useStoreWithEqualityFn(useSessionStore, selector, Object.is);
}

const EMPTY_ORDER: string[] = [];
const EMPTY_PROJECTS: SidebarProjectEntry[] = [];
const EMPTY_WORKSPACES: SidebarWorkspacePlacement[] = [];
const EMPTY_PROJECT_NAMES = new Map<string, string>();

export function formatRegisteredHostIdsKey(hosts: readonly { serverId: string }[]): string {
  if (hosts.length === 0) return "";
  return hosts.map((host) => host.serverId).join("\0");
}

export interface SidebarWorkspacesListResult {
  workspaceSortSupported: boolean;
  /** Every visible host records the user's own message times ("Your last message" sort). */
  ownMessageSortSupported: boolean;
  workspacePlacements: SidebarWorkspacePlacement[];
  projects: SidebarProjectEntry[];
  /** Workspaces that belong to no project, across every host, in the active sort. */
  unownedWorkspaces: SidebarWorkspacePlacement[];
  projectNamesByViewKey: Map<string, string>;
  isLoading: boolean;
  isInitialLoad: boolean;
  isRevalidating: boolean;
  registeredHostIdsKey: string;
  allCachedDirectoriesSettled: boolean;
  refreshAll: () => void;
}

export function useSidebarWorkspacesList(options?: {
  hostFilters?: readonly string[];
  enabled?: boolean;
  demandEnabled?: boolean;
}): SidebarWorkspacesListResult {
  const runtime = getHostRuntimeStore();
  const allHosts = useHosts();
  const hostRegistryLoaded = useHostRegistryLoaded();
  const allServerIds = useMemo(() => allHosts.map((h) => h.serverId), [allHosts]);

  const storeHostFilters = useSidebarViewStore((state) => state.hostFilters);
  const hostFilters = options?.hostFilters ?? storeHostFilters;
  const reconcileHostFilters = useSidebarViewStore((state) => state.reconcileHostFilters);
  const isActive = options?.enabled !== false;
  const isDemandActive = options?.demandEnabled ?? isActive;

  const serverIds = useMemo(() => {
    if (hostFilters.length === 0) {
      return allServerIds;
    }
    const selected = new Set(hostFilters);
    const matched = allServerIds.filter((id) => selected.has(id));
    // Registry has settled but none of the pinned hosts still exist — fall back to every
    // host rather than leaving the sidebar empty.
    if (hostRegistryLoaded && matched.length === 0) {
      return allServerIds;
    }
    return matched;
  }, [allServerIds, hostFilters, hostRegistryLoaded]);
  useEffect(() => {
    if (!isDemandActive) return;
    const releases = serverIds.map((serverId) => runtime.acquireDirectoryDemand(serverId));
    return () => releases.forEach((release) => release());
  }, [isDemandActive, runtime, serverIds]);

  useEffect(() => {
    if (!hostRegistryLoaded) {
      return;
    }
    reconcileHostFilters(allServerIds);
  }, [allServerIds, hostRegistryLoaded, reconcileHostFilters]);

  const persistedProjectOrder = useSidebarOrderStore((state) => state.projectOrder ?? EMPTY_ORDER);

  const directoryServerIds = useWorkspaceDirectoryServerIds(serverIds);
  const settledCacheServerIds = useSettledCachedDirectoryServerIds(serverIds);

  const workspaceSort = useSidebarViewStore((state) => state.workspaceSort);
  const groupMode = useSidebarViewStore((state) => state.groupMode);
  const sortSupport = useHostFeatureAvailabilityMap(directoryServerIds, "workspaceSortTimes");
  // Cached workspaces are visible before their host sends server info.
  const workspaceSortSupported = ![...sortSupport.values()].includes(false);
  const ownMessageSupport = useHostFeatureAvailabilityMap(
    directoryServerIds,
    "workspaceOwnMessageTimes",
  );
  // Offered once any host records your own messages; rows on older hosts fall back to Last prompt.
  const ownMessageSortSupported = [...ownMessageSupport.values()].includes(true);
  const projectSort = resolveProjectSort(workspaceSort);
  // Name and activity sort in the sidebar model, on top of the manual structure.
  const structureSort = isSidebarModelSort(projectSort) ? "manual" : projectSort;
  // Inbox mode orders rows itself, but its manual sort follows the saved drag order, so the
  // structure keeps that order for it.
  const sort =
    (groupMode === "project" && (structureSort === "manual" || workspaceSortSupported)) ||
    (groupMode === "inbox" && structureSort === "manual")
      ? structureSort
      : undefined;
  const { projects: hostProjects, unownedWorkspaceKeys } = useWorkspaceStructure(
    directoryServerIds,
    sort,
  );

  const selectPlacements = useMemo(createSidebarWorkspacePlacementSelector, []);
  const sidebarModel = useMemo(
    () =>
      selectPlacements({
        projects: hostProjects,
        unownedWorkspaceKeys,
        serverIds: directoryServerIds,
      }),
    [directoryServerIds, hostProjects, selectPlacements, unownedWorkspaceKeys],
  );

  const projects = sidebarModel.projects.length > 0 ? sidebarModel.projects : EMPTY_PROJECTS;
  const unownedWorkspaces =
    sidebarModel.unownedWorkspaces.length > 0 ? sidebarModel.unownedWorkspaces : EMPTY_WORKSPACES;
  const workspacePlacements =
    sidebarModel.workspaces.length > 0 ? sidebarModel.workspaces : EMPTY_WORKSPACES;
  const projectNamesByViewKey =
    sidebarModel.projectNamesByViewKey.size > 0
      ? sidebarModel.projectNamesByViewKey
      : EMPTY_PROJECT_NAMES;

  // Persisted-order reconciliation runs against the canonical (manual-ordered) `projects`. The
  // sidebar-only "Sort by" preference is applied downstream in the sidebar model (where the
  // workspace entries live), so it never rewrites the saved manual drag order.
  useEffect(() => {
    const orderStore = useSidebarOrderStore.getState();
    const updates = computeSidebarOrderUpdates({
      projects,
      persistedProjectOrder,
      getWorkspaceOrder: sort === "manual" ? orderStore.getWorkspaceOrder : undefined,
    });

    if (updates.projectOrder) {
      orderStore.setProjectOrder(updates.projectOrder);
    }
    for (const update of updates.workspaceOrders) {
      orderStore.setWorkspaceOrder(update.projectViewKey, update.order);
    }
  }, [persistedProjectOrder, projects, sort]);

  const refreshAll = useCallback(() => {
    if (!isActive) return;
    for (const serverId of serverIds) {
      void runtime.refreshDirectories(serverId).catch((error) => {
        console.error("[WorkspaceFetch][sidebar-refresh] failed", {
          serverId,
          error,
        });
      });
    }
  }, [isActive, runtime, serverIds]);

  const registeredHostIdsKey = formatRegisteredHostIdsKey(allHosts);
  const allCachedDirectoriesSettled =
    (hostRegistryLoaded || serverIds.length > 0) &&
    settledCacheServerIds.length === serverIds.length;

  const { isLoading, isInitialLoad, isRevalidating } = deriveSidebarLoadingState({
    isActive,
    hostRegistryLoaded,
    serverIds,
    hydratedServerIds: directoryServerIds,
    hasProjects: projects.length > 0 || unownedWorkspaces.length > 0,
  });

  // The sidebar model spreads this into the value every sidebar surface reads, so it changes only
  // when one of its fields does.
  return useMemo(
    () => ({
      workspaceSortSupported,
      ownMessageSortSupported,
      workspacePlacements,
      projects,
      unownedWorkspaces,
      projectNamesByViewKey,
      isLoading,
      isInitialLoad,
      isRevalidating,
      registeredHostIdsKey,
      allCachedDirectoriesSettled,
      refreshAll,
    }),
    [
      workspaceSortSupported,
      ownMessageSortSupported,
      workspacePlacements,
      projects,
      unownedWorkspaces,
      projectNamesByViewKey,
      isLoading,
      isInitialLoad,
      isRevalidating,
      registeredHostIdsKey,
      allCachedDirectoriesSettled,
      refreshAll,
    ],
  );
}
