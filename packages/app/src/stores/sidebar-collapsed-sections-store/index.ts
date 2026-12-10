import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import {
  type CollapsedProjectsState,
  type PersistedCollapsedProjects,
  type SidebarSectionKeys,
  collapseAllSections,
  expandAllSections,
  mergePersistedCollapsedProjects,
  PersistedCollapsedProjectsSchema,
  serializeCollapsedProjects,
  setProjectCollapsed,
  toggleArchivedExpanded,
  togglePinnedCollapsed,
  togglePluginsCollapsed,
  // Disabled locally: collapsing the Workspaces section is hidden in WorkspacesSectionHeader.
  // toggleWorkspacesCollapsed,
  toggleProjectCollapsed,
  toggleWorkspaceGroupCollapsed,
} from "./state";

interface SidebarCollapsedSectionsState extends CollapsedProjectsState {
  toggleProjectCollapsed: (projectKey: string) => void;
  setProjectCollapsed: (projectKey: string, collapsed: boolean) => void;
  toggleWorkspaceGroupCollapsed: (workspaceGroupKey: string) => void;
  togglePinnedCollapsed: () => void;
  collapseAllSections: (sections: SidebarSectionKeys) => void;
  expandAllSections: (collapsedByDefaultGroupKeys?: readonly string[]) => void;
  toggleWorkspacesCollapsed: () => void;
  togglePluginsCollapsed: () => void;
  toggleArchivedExpanded: () => void;
}

export const useSidebarCollapsedSectionsStore = create<SidebarCollapsedSectionsState>()(
  persist<SidebarCollapsedSectionsState, [], [], PersistedCollapsedProjects>(
    (set) => ({
      collapsedProjectKeys: new Set(),
      collapsedWorkspaceGroupKeys: new Set(),
      collapsedPinned: false,
      collapsedWorkspaces: false,
      collapsedPlugins: false,
      expandedArchived: false,
      toggleProjectCollapsed: (projectKey) =>
        set((state) => toggleProjectCollapsed(state, projectKey)),
      setProjectCollapsed: (projectKey, collapsed) =>
        set((state) => setProjectCollapsed(state, projectKey, collapsed)),
      toggleWorkspaceGroupCollapsed: (workspaceGroupKey) =>
        set((state) => toggleWorkspaceGroupCollapsed(state, workspaceGroupKey)),
      togglePinnedCollapsed: () => set((state) => togglePinnedCollapsed(state)),
      collapseAllSections: (sections) => set((state) => collapseAllSections(state, sections)),
      expandAllSections: (collapsedByDefaultGroupKeys) =>
        set((state) => expandAllSections(state, collapsedByDefaultGroupKeys)),
      // Disabled locally: keep Workspaces permanently expanded (see WorkspacesSectionHeader).
      // toggleWorkspacesCollapsed: () => set((state) => toggleWorkspacesCollapsed(state)),
      toggleWorkspacesCollapsed: () => undefined,
      togglePluginsCollapsed: () => set((state) => togglePluginsCollapsed(state)),
      toggleArchivedExpanded: () => set((state) => toggleArchivedExpanded(state)),
    }),
    {
      name: "sidebar-collapsed-sections",
      storage: createValidatedPersistStorage(AsyncStorage, PersistedCollapsedProjectsSchema),
      partialize: (state) => serializeCollapsedProjects(state),
      merge: (persistedState, currentState) => {
        const merged = mergePersistedCollapsedProjects(persistedState, currentState);
        // Disabled locally: ignore any persisted collapsedWorkspaces flag while the header toggle
        // is hidden so an existing saved state cannot leave the Workspaces list stuck collapsed.
        return merged.collapsedWorkspaces ? { ...merged, collapsedWorkspaces: false } : merged;
      },
    },
  ),
);
