import type { SidebarStateBucket } from "@/hooks/sidebar-workspaces-view-model";
import type { ActiveWorkspaceSelection } from "@/stores/last-workspace-selection";

export interface SidebarGroupItem {
  serverId: string;
  workspaceId: string;
}

export interface SidebarGroupVisibilityInput<T> {
  items: readonly T[];
  /** "Show more" revealed the rows past the limit. */
  expanded: boolean;
  /** The container is folded to its header. */
  collapsed: boolean;
  policy: SidebarGroupVisibilityPolicy<T>;
  /** The workspace the group's rows highlight as selected. Null when no row can be selected. */
  selection: ActiveWorkspaceSelection | null;
}

export interface SidebarGroupVisibility<T> {
  /**
   * The open workspace when a collapsed header would hide it, or, in Pinned groups only, when
   * the limit would. Rendered before `visibleItems`, outside any drag list. Never also present in
   * `visibleItems`. Workspace groups keep a limit-hidden open row in `visibleItems` at its group
   * position, so Show less never reorders rows.
   */
  leadingItem: T | null;
  visibleItems: T[];
  canToggle: boolean;
  /** How many rows "Show more" reveals. */
  hiddenCount: number;
}

export type SidebarGroupVisibilityPolicy<T> =
  | { kind: "pinned" }
  | { kind: "workspaces"; getStatusBucket: (item: T) => SidebarStateBucket };

// A placement can outrun its entry: a retained sidebar that is inactive (compact layout with the
// sidebar closed) or still waiting for sessions keeps an empty entry map. A missing entry renders
// no row, so it counts as Done and claims no slot past the limit.
export function createWorkspaceVisibilityPolicy<T extends { workspaceKey: string }>(
  entriesByKey: ReadonlyMap<string, { statusBucket: SidebarStateBucket }>,
): SidebarGroupVisibilityPolicy<T> {
  return {
    kind: "workspaces",
    getStatusBucket: (item) => entriesByKey.get(item.workspaceKey)?.statusBucket ?? "done",
  };
}

const STATUS_ROW_VISIBILITY: SidebarGroupVisibilityPolicy<{ statusBucket: SidebarStateBucket }> = {
  kind: "workspaces",
  getStatusBucket: (row) => row.statusBucket,
};

// Unread finished work is still finished: reading a row must not move it behind Show more.
const READ_STATE_BLIND_ROW_VISIBILITY: SidebarGroupVisibilityPolicy<{
  statusBucket: SidebarStateBucket;
}> = {
  kind: "workspaces",
  getStatusBucket: (row) => (row.statusBucket === "attention" ? "done" : row.statusBucket),
};

/**
 * Show less for rows that carry their own status. `capsUnreadAsDone` caps unread finished rows
 * like read ones, for lists where reading must not hide a row.
 */
export function statusRowVisibilityPolicy(
  capsUnreadAsDone: boolean,
): SidebarGroupVisibilityPolicy<{ statusBucket: SidebarStateBucket }> {
  return capsUnreadAsDone ? READ_STATE_BLIND_ROW_VISIBILITY : STATUS_ROW_VISIBILITY;
}

function isOpenWorkspace(
  item: SidebarGroupItem,
  selection: ActiveWorkspaceSelection | null,
): boolean {
  return (
    selection !== null &&
    item.serverId === selection.serverId &&
    item.workspaceId === selection.workspaceId
  );
}

/**
 * The row a collapsed container keeps under its header. Pinned, Workspaces, a project or status
 * group and Archived all fold through here. Upstream keeps the open workspace's row; this fork
 * folds a container to its header alone, so folded means folded and the header bar and the open
 * tab say where you are.
 */
export function selectCollapsedRow<T extends SidebarGroupItem>(
  _items: readonly T[],
  _selection: ActiveWorkspaceSelection | null,
): T | null {
  return null;
}

export function selectSidebarGroupVisibility<T extends SidebarGroupItem>(
  input: SidebarGroupVisibilityInput<T>,
): SidebarGroupVisibility<T> {
  const { items, expanded, policy, selection } = input;
  if (input.collapsed) {
    return {
      leadingItem: selectCollapsedRow(items, selection),
      visibleItems: [],
      canToggle: false,
      hiddenCount: 0,
    };
  }
  const limit = policy.kind === "pinned" ? 20 : 7;
  const baseline: T[] = [];
  let leadingItem: T | null = null;
  let hiddenCount = 0;

  items.forEach((item, index) => {
    const inBaseline =
      index < limit || (policy.kind === "workspaces" && policy.getStatusBucket(item) !== "done");
    if (inBaseline) {
      baseline.push(item);
    } else if (leadingItem === null && isOpenWorkspace(item, selection)) {
      leadingItem = item;
      if (policy.kind === "workspaces") baseline.push(item);
    } else {
      hiddenCount += 1;
    }
  });
  const canToggle = hiddenCount > 0;

  if (expanded || !canToggle) {
    return { leadingItem: null, visibleItems: items.slice(), canToggle, hiddenCount };
  }

  return {
    leadingItem: policy.kind === "pinned" ? leadingItem : null,
    visibleItems: baseline,
    canToggle,
    hiddenCount,
  };
}
