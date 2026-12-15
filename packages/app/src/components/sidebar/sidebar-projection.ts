import type { TFunction } from "i18next";
import { buildStatusGroups } from "@/hooks/sidebar-status-view-model";
import { buildInboxGroups, type InboxSortKeys } from "@/hooks/sidebar-inbox-view-model";
import { sortUngroupedWorkspaces } from "@/hooks/sidebar-ungrouped-view-model";
import {
  splitPinnedSidebarGroups,
  type PinnedSidebarGroups,
  type PinnedSidebarKeys,
} from "@/hooks/use-sidebar-pins";
import type {
  SidebarProjectEntry,
  SidebarWorkspaceEntry,
  SidebarWorkspacePlacement,
} from "@/hooks/use-sidebar-workspaces-list";
import type { SidebarGroupMode } from "@/stores/sidebar-view-store";
import {
  resolveSidebarProjectIconTargets,
  type SidebarProjectIconTarget,
} from "@/utils/sidebar-project-row-model";
import {
  buildSidebarShortcutSections,
  type SidebarShortcutModel,
  type SidebarShortcutSection,
} from "@/utils/sidebar-shortcuts";
import {
  inboxWorkspaceGroups,
  isSidebarWorkspaceGroupCollapsed,
  SIDEBAR_SETTLED_PROJECTS_GROUP_KEY,
  orderSidebarWorkspaceGroups,
  statusWorkspaceGroups,
  type SidebarWorkspaceGroup,
} from "./sidebar-labels";
import { resolveUngroupedSortForHosts, type SidebarSort } from "./sidebar-sort";

const UNGROUPED_GROUP_KEY = "all";
/** The project-mode group of workspaces that belong to no project. Folds like any group. */
export const NO_PROJECT_GROUP_KEY = "no-project";
const EMPTY_WORKSPACE_GROUPS: SidebarWorkspaceGroup[] = [];

export interface SidebarStructuralProjection {
  pinnedGroups: PinnedSidebarGroups;
  projectIconTargets: SidebarProjectIconTarget[];
}

export interface SidebarProjection {
  pinnedGroups: PinnedSidebarGroups;
  workspaceGroups: SidebarWorkspaceGroup[];
  /**
   * The project icons this projection needs fetched, keyed by `projectViewKey` — one per project,
   * whatever the mode groups by. It sits here rather than beside `useProjectIcons` in the list
   * because it is the same `projects` the rows above are projected from: a mode that renders a
   * row can only ever ask for an icon this list already covers. It used to be derived in the
   * list, under a `groupMode === "status"` gate written when status was the only mode that put
   * icons on rows.
   */
  projectIconTargets: SidebarProjectIconTarget[];
  shortcutModel: SidebarShortcutModel;
}

/**
 * A project settles when none of its workspaces has an open agent. Unknown (agents still
 * loading, or no entry yet) reads as open, as in the inbox, so a cold start settles nothing;
 * a project with no workspaces has nothing open.
 */
export function isSidebarProjectSettled(
  project: SidebarProjectEntry,
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>,
): boolean {
  return project.workspaces.every(
    (workspace) => workspaceEntriesByKey.get(workspace.workspaceKey)?.hasOpenAgents === false,
  );
}

export interface SidebarProjectionInput {
  projects: SidebarProjectEntry[];
  unownedWorkspaces: SidebarWorkspacePlacement[];
  pinnedKeys: PinnedSidebarKeys;
  pinnedWorkspaceOrder: string[];
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
  projectNamesByViewKey: Map<string, string>;
  groupMode: SidebarGroupMode;
  /** Project mode docks projects with no open agents under Settled. */
  settleIdleProjects: boolean;
  workspaceSort: SidebarSort;
  /** False when a host predates the Created and Last prompt times. */
  workspaceSortSupported: boolean;
  /** Finish times at or after this keep their own "Recently done" group; `null` is off. */
  recentlyDoneSince: number | null;
  /** How inbox mode orders the rows inside each group. */
  inboxSortKeys: InboxSortKeys;
  pinnedCollapsed: boolean;
  /** The Workspaces section is folded to its header, so none of its rows are reachable. */
  workspacesCollapsed: boolean;
  collapsedProjectKeys: ReadonlySet<string>;
  collapsedWorkspaceGroupKeys: ReadonlySet<string>;
  t: TFunction;
}

export function buildSidebarStructuralProjection(input: {
  projects: SidebarProjectEntry[];
  unownedWorkspaces: SidebarWorkspacePlacement[];
  pinnedKeys: PinnedSidebarKeys;
  pinnedWorkspaceOrder: string[];
}): SidebarStructuralProjection {
  return {
    pinnedGroups: splitPinnedSidebarGroups({
      projects: input.projects,
      unownedWorkspaces: input.unownedWorkspaces,
      keys: input.pinnedKeys,
      pinnedWorkspaceOrder: input.pinnedWorkspaceOrder,
    }),
    projectIconTargets: resolveSidebarProjectIconTargets(input.projects),
  };
}

export function buildSidebarWorkspaceGroups(input: {
  groupMode: SidebarGroupMode;
  pinnedKeys: PinnedSidebarKeys;
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
  projectNamesByViewKey: Map<string, string>;
  recentlyDoneSince: number | null;
  inboxSortKeys: InboxSortKeys;
  workspaceSort: SidebarSort;
  workspaceSortSupported: boolean;
  t: TFunction;
}): SidebarWorkspaceGroup[] {
  if (input.groupMode === "project") {
    return EMPTY_WORKSPACE_GROUPS;
  }
  const pinnedWorkspaceKeys = new Set(input.pinnedKeys.pinnedWorkspaceKeys);
  const unpinnedWorkspaces = Array.from(input.workspaceEntriesByKey.values()).filter(
    (workspace) => !pinnedWorkspaceKeys.has(workspace.workspaceKey),
  );
  // One switch decides both what the list groups by and what the keyboard shortcuts walk, so the
  // two cannot disagree and a new grouping mode is a compile error here rather than a silent
  // fall-through to the project rows.
  return buildWorkspaceGroups(input, unpinnedWorkspaces);
}

export function buildSidebarShortcutModel(input: {
  groupMode: SidebarGroupMode;
  pinnedGroups: PinnedSidebarGroups;
  workspaceGroups: SidebarWorkspaceGroup[];
  /** Project mode reads it to split off Settled projects. */
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
  settleIdleProjects: boolean;
  pinnedCollapsed: boolean;
  workspacesCollapsed: boolean;
  collapsedProjectKeys: ReadonlySet<string>;
  collapsedWorkspaceGroupKeys: ReadonlySet<string>;
}): SidebarShortcutModel {
  const sections: SidebarShortcutSection[] = [];
  if (!input.pinnedCollapsed) {
    sections.push({ workspaces: input.pinnedGroups.pinnedChats });
  }
  // Nothing under a folded Workspaces header is on screen to walk to.
  if (!input.workspacesCollapsed) {
    sections.push(...workspaceSections(input, input.pinnedGroups, input.workspaceGroups));
  }
  return buildSidebarShortcutSections({ sections });
}

export function buildSidebarProjection(input: SidebarProjectionInput): SidebarProjection {
  const structural = buildSidebarStructuralProjection({
    projects: input.projects,
    unownedWorkspaces: input.unownedWorkspaces,
    pinnedKeys: input.pinnedKeys,
    pinnedWorkspaceOrder: input.pinnedWorkspaceOrder,
  });
  const workspaceGroups = buildSidebarWorkspaceGroups(input);
  const shortcutModel = buildSidebarShortcutModel({
    groupMode: input.groupMode,
    pinnedGroups: structural.pinnedGroups,
    workspaceGroups,
    workspaceEntriesByKey: input.workspaceEntriesByKey,
    settleIdleProjects: input.settleIdleProjects,
    pinnedCollapsed: input.pinnedCollapsed,
    workspacesCollapsed: input.workspacesCollapsed,
    collapsedProjectKeys: input.collapsedProjectKeys,
    collapsedWorkspaceGroupKeys: input.collapsedWorkspaceGroupKeys,
  });

  return {
    pinnedGroups: structural.pinnedGroups,
    workspaceGroups,
    projectIconTargets: structural.projectIconTargets,
    shortcutModel,
  };
}

/** The unpinned projects split as project mode draws them: the main list, then Settled. */
export function splitSettledProjects(
  projects: readonly SidebarProjectEntry[],
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>,
  settleIdleProjects: boolean,
): { main: SidebarProjectEntry[]; settled: SidebarProjectEntry[] } {
  if (!settleIdleProjects) return { main: [...projects], settled: [] };
  const main: SidebarProjectEntry[] = [];
  const settled: SidebarProjectEntry[] = [];
  for (const project of projects) {
    (isSidebarProjectSettled(project, workspaceEntriesByKey) ? settled : main).push(project);
  }
  return { main, settled };
}

function workspaceSections(
  input: {
    groupMode: SidebarGroupMode;
    workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
    settleIdleProjects: boolean;
    collapsedProjectKeys: ReadonlySet<string>;
    collapsedWorkspaceGroupKeys: ReadonlySet<string>;
  },
  pinnedGroups: PinnedSidebarGroups,
  workspaceGroups: SidebarWorkspaceGroup[],
): SidebarShortcutSection[] {
  if (input.groupMode === "project") {
    const toSection = (project: SidebarProjectEntry) => ({
      workspaces: project.workspaces,
      collapsed: input.collapsedProjectKeys.has(project.viewKey),
    });
    const { main, settled } = splitSettledProjects(
      pinnedGroups.unpinnedProjects,
      input.workspaceEntriesByKey,
      input.settleIdleProjects,
    );
    // Draw order: the main list, then the docked Settled section, which is skipped while folded.
    const settledCollapsed = isSidebarWorkspaceGroupCollapsed(
      { key: SIDEBAR_SETTLED_PROJECTS_GROUP_KEY, docked: true, header: { kind: "minimal" } },
      input.collapsedWorkspaceGroupKeys,
    );
    const projectSections = [
      ...main.map(toSection),
      ...(settledCollapsed ? [] : settled.map(toSection)),
    ];
    if (pinnedGroups.unpinnedUnownedWorkspaces.length === 0) {
      return projectSections;
    }
    // The No project group sits above the projects, so its rows take the first numbers.
    const noProjectSection = {
      workspaces: pinnedGroups.unpinnedUnownedWorkspaces,
      collapsed: input.collapsedWorkspaceGroupKeys.has(NO_PROJECT_GROUP_KEY),
    };
    return [noProjectSection, ...projectSections];
  }
  return workspaceGroups.map((group) => ({
    workspaces: group.rows,
    // A headerless group has no control to collapse it.
    collapsed: isSidebarWorkspaceGroupCollapsed(group, input.collapsedWorkspaceGroupKeys),
  }));
}

/**
 * Project mode keeps its project headers and groups nothing; status and inbox mode group the
 * rows; no grouping puts every row in one group that has no header.
 */
function buildWorkspaceGroups(
  input: {
    groupMode: SidebarGroupMode;
    projectNamesByViewKey: Map<string, string>;
    recentlyDoneSince: number | null;
    inboxSortKeys: InboxSortKeys;
    workspaceSort: SidebarSort;
    workspaceSortSupported: boolean;
    t: TFunction;
  },
  unpinnedWorkspaces: SidebarWorkspaceEntry[],
): SidebarWorkspaceGroup[] {
  switch (input.groupMode) {
    case "project":
      return EMPTY_WORKSPACE_GROUPS;
    case "status":
      return statusWorkspaceGroups(
        buildStatusGroups(
          unpinnedWorkspaces,
          input.projectNamesByViewKey,
          input.t,
          input.recentlyDoneSince,
        ),
      );
    // Already in draw order, so every reader of these groups walks what the list shows.
    case "inbox":
      return orderSidebarWorkspaceGroups(
        inboxWorkspaceGroups(buildInboxGroups(unpinnedWorkspaces, input.inboxSortKeys, input.t)),
      );
    case "none":
      return unpinnedWorkspaces.length === 0
        ? EMPTY_WORKSPACE_GROUPS
        : [
            {
              key: UNGROUPED_GROUP_KEY,
              label: "",
              rows: sortUngroupedWorkspaces(
                unpinnedWorkspaces,
                resolveUngroupedSortForHosts(input.workspaceSort, input.workspaceSortSupported),
                input.projectNamesByViewKey,
              ),
              header: { kind: "none" },
            },
          ];
  }
}
