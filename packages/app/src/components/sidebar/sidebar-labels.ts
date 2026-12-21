import type { WorkspaceLabelProjection } from "@/workspace-labels";
import { workspaceLabelKey } from "@getpaseo/protocol/workspace-labels";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import { SIDEBAR_UNLABELLED_LABEL_KEY, type SidebarLabelFilter } from "@/stores/sidebar-view-store";
import type { StatusGroup, StatusGroupKey } from "@/hooks/sidebar-status-view-model";
import type { InboxGroup } from "@/hooks/sidebar-inbox-view-model";

/**
 * What sits above a group's rows: the status icon and label, a muted label with a count, or
 * nothing at all, in which case the rows are the list itself and can never be folded away.
 */
export type SidebarWorkspaceGroupHeader =
  | { kind: "status"; bucket: StatusGroupKey }
  | { kind: "minimal" }
  | { kind: "none" };

export interface SidebarWorkspaceGroup {
  key: string;
  label: string;
  rows: SidebarWorkspaceEntry[];
  header: SidebarWorkspaceGroupHeader;
  /**
   * Sits at the bottom of the sidebar while everything fits, scrolls with the rest after, and
   * starts folded. The collapsed-sections store holds a docked key while the user has the group
   * open, so read collapse state through `isSidebarWorkspaceGroupCollapsed`, never the set.
   */
  docked?: boolean;
  /** Rows sit faded and gray until hovered or opened. */
  quiet?: boolean;
  /** Finished rows here settle with a swipe right; see `canSwipeToSettle`. */
  swipeToSettle?: boolean;
  /**
   * The rows share one drag list with Pinned, split by the Workspaces header: dragging a row
   * up across it pins the row, and dragging a pinned row down across it unpins it.
   */
  dragToPin?: boolean;
  /**
   * Show less caps unread finished rows like read ones. Status mode leaves this off because
   * its unread rows have their own group.
   */
  capsUnreadAsDone?: boolean;
}

/**
 * Groups in the order they draw: docked groups after the rest, whatever order they were built
 * in. The list, its visible-keys reader and the shortcuts all walk this one order.
 */
export function orderSidebarWorkspaceGroups(
  groups: readonly SidebarWorkspaceGroup[],
): SidebarWorkspaceGroup[] {
  return [...groups.filter((group) => !group.docked), ...groups.filter((group) => group.docked)];
}

/** The docked Settled section of project grouping; it folds like an inbox group. */
export const SIDEBAR_SETTLED_PROJECTS_GROUP_KEY = "projects:settled";

/** Every group that starts folded, whether or not it has rows right now. */
export const SIDEBAR_DOCKED_GROUP_KEYS: readonly string[] = [
  "inbox:running",
  "inbox:settled",
  SIDEBAR_SETTLED_PROJECTS_GROUP_KEY,
];

/**
 * Only finished work settles by swipe, as in T3: a row that is working, waiting on you or failed
 * still has something to show, and one with no open agents is already settled.
 */
export function canSwipeToSettle(workspace: SidebarWorkspaceEntry): boolean {
  return (
    workspace.hasOpenAgents === true &&
    (workspace.statusBucket === "done" || workspace.statusBucket === "attention")
  );
}

export function isSidebarWorkspaceGroupCollapsed(
  group: Pick<SidebarWorkspaceGroup, "key" | "docked" | "header">,
  toggledKeys: ReadonlySet<string>,
): boolean {
  if (group.header.kind === "none") return false;
  return toggledKeys.has(group.key) !== (group.docked === true);
}

/**
 * Inbox keys carry their own prefix so folding a group in one mode leaves the other mode alone.
 * Done is the list itself, so it has no header. Working and Settled ask nothing of you, so they
 * dock under minimal headers, and Settled rows sit gray.
 */
export function inboxWorkspaceGroups(groups: readonly InboxGroup[]): SidebarWorkspaceGroup[] {
  return groups.map((group) => {
    const base = {
      key: `inbox:${group.key}`,
      label: group.label,
      rows: group.rows,
      capsUnreadAsDone: true,
    };
    if (group.key === "done") {
      return { ...base, header: { kind: "none" }, swipeToSettle: true, dragToPin: true };
    }
    return {
      ...base,
      header: { kind: "minimal" },
      docked: true,
      quiet: group.key === "settled",
    };
  });
}

export function statusWorkspaceGroups(groups: readonly StatusGroup[]): SidebarWorkspaceGroup[] {
  return groups.map((group) => ({
    key: group.key,
    label: group.label,
    rows: group.rows,
    header: { kind: "status", bucket: group.key },
  }));
}

/**
 * Applies the Labels page's selection to the sidebar.
 *
 * `Unlabelled` is a row like any other, so it is a key in the same list rather than a boolean
 * beside it; the only thing that makes it special is what the key asks of a workspace.
 * Selecting several labels includes workspaces carrying any of them.
 */
export function filterWorkspacesByLabels(
  input: { workspaces: readonly SidebarWorkspaceEntry[] } & SidebarLabelFilter,
): SidebarWorkspaceEntry[] {
  const { workspaces, labels } = input;
  if (labels.length === 0) return [...workspaces];
  return workspaces.filter((workspace) => {
    // Whitespace-only names normalize away, so `size === 0` is exactly "carries no real label"
    // and the empty key can only ever mean Unlabelled.
    const keys = new Set((workspace.labels ?? []).map(workspaceLabelKey).filter(Boolean));
    const matches = (key: string) =>
      key === SIDEBAR_UNLABELLED_LABEL_KEY ? keys.size === 0 : keys.has(key);
    return labels.some(matches);
  });
}

export function resolveActiveLabelFilter(input: {
  filter: SidebarLabelFilter;
  projection: WorkspaceLabelProjection;
  workspaces: Iterable<SidebarWorkspaceEntry>;
}): SidebarLabelFilter {
  const { filter, projection, workspaces } = input;
  if (filter.labels.length === 0) return filter;
  const known = new Set<string>();
  for (const host of projection.hosts) {
    for (const label of host.labels) known.add(workspaceLabelKey(label.name));
  }
  for (const workspace of workspaces) {
    for (const name of workspace.labels ?? []) known.add(workspaceLabelKey(name));
  }
  const labels = filter.labels.filter(
    (key) => key === SIDEBAR_UNLABELLED_LABEL_KEY || known.has(key),
  );
  if (labels.length === filter.labels.length) return filter;
  return labels.length > 0 ? { labels } : EMPTY_LABEL_FILTER;
}

const EMPTY_LABEL_FILTER: SidebarLabelFilter = { labels: [] };
