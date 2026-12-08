import type { TFunction } from "i18next";
import type { SidebarWorkspaceEntry } from "@/hooks/sidebar-workspaces-view-model";
import type { ProjectSort } from "@/components/sidebar/sidebar-sort";
import { workspaceSortTime } from "@/projects/workspace-structure";

/**
 * Inbox grouping, as T3 lays its list out: one list of everything that is back with you, then
 * what is still working, then what has nothing open. Needing input or failing does not earn a
 * section; the row's status dot says it. Read and unread share the list, so opening a workspace
 * never moves its row; only an agent changing state does.
 */
export type InboxGroupKey = "done" | "running" | "settled";

const INBOX_GROUP_ORDER: readonly InboxGroupKey[] = ["done", "running", "settled"];

const INBOX_GROUP_LABEL_KEYS = {
  done: "sidebar.statusBucket.done",
  running: "sidebar.statusBucket.working",
  settled: "sidebar.statusBucket.settled",
} as const satisfies Record<InboxGroupKey, string>;

export interface InboxGroup {
  key: InboxGroupKey;
  label: string;
  rows: SidebarWorkspaceEntry[];
}

/** The keys a row is ordered by. Name and manual order need the sidebar model, so it hands them in. */
export interface InboxSortKeys {
  sort: ProjectSort;
  labelByKey: ReadonlyMap<string, string>;
  /** Position in the project-mode list, for the manual sort. */
  manualIndexByKey: ReadonlyMap<string, number>;
}

export function resolveInboxGroupKey(workspace: SidebarWorkspaceEntry): InboxGroupKey {
  switch (workspace.statusBucket) {
    // Waiting on background work or other agents is still working, not back with you.
    case "running":
    case "waiting":
      return "running";
    // Anything not actively running or waiting settles once all of its open agents are closed;
    // unknown (agents still loading) reads as open so a cold start does not settle everything.
    case "needs_input":
    case "failed":
    case "attention":
    case "done":
      return workspace.hasOpenAgents === false ? "settled" : "done";
  }
}

export function buildInboxGroups(
  workspaces: readonly SidebarWorkspaceEntry[],
  sortKeys: InboxSortKeys,
  t: TFunction,
): InboxGroup[] {
  const rowsByKey = new Map<InboxGroupKey, SidebarWorkspaceEntry[]>();
  for (const workspace of workspaces) {
    const key = resolveInboxGroupKey(workspace);
    const rows = rowsByKey.get(key);
    if (rows) rows.push(workspace);
    else rowsByKey.set(key, [workspace]);
  }

  const compare = createInboxRowComparator(sortKeys);
  const groups: InboxGroup[] = [];
  for (const key of INBOX_GROUP_ORDER) {
    const rows = rowsByKey.get(key);
    if (!rows || rows.length === 0) continue;
    rows.sort(compare);
    groups.push({ key, label: t(INBOX_GROUP_LABEL_KEYS[key]), rows });
  }
  return groups;
}

function createInboxRowComparator(
  keys: InboxSortKeys,
): (a: SidebarWorkspaceEntry, b: SidebarWorkspaceEntry) => number {
  const byKey = (a: SidebarWorkspaceEntry, b: SidebarWorkspaceEntry) =>
    a.workspaceKey.localeCompare(b.workspaceKey);
  switch (keys.sort) {
    case "name": {
      const labelOf = (row: SidebarWorkspaceEntry) =>
        keys.labelByKey.get(row.workspaceKey) ?? row.name;
      return (a, b) =>
        labelOf(a).localeCompare(labelOf(b), undefined, { numeric: true, sensitivity: "base" }) ||
        byKey(a, b);
    }
    case "manual": {
      const indexOf = (row: SidebarWorkspaceEntry) =>
        keys.manualIndexByKey.get(row.workspaceKey) ?? Number.MAX_SAFE_INTEGER;
      return (a, b) => indexOf(a) - indexOf(b) || byKey(a, b);
    }
    case "activity":
      return newestFirst((row) => row.activityAt?.getTime() ?? 0, byKey);
    // Created and Last prompt read the same times, with the same fallback, as project grouping.
    case "created":
    case "lastPrompt": {
      const sort = keys.sort;
      return newestFirst((row) => workspaceSortTime(row, sort), byKey);
    }
    case "ownMessage":
      return newestFirst((row) => (row.lastOwnMessageAt ?? row.createdAt)?.getTime() ?? 0, byKey);
  }
}

function newestFirst(
  timeOf: (row: SidebarWorkspaceEntry) => number,
  tieBreak: (a: SidebarWorkspaceEntry, b: SidebarWorkspaceEntry) => number,
): (a: SidebarWorkspaceEntry, b: SidebarWorkspaceEntry) => number {
  return (a, b) => timeOf(b) - timeOf(a) || tieBreak(a, b);
}
