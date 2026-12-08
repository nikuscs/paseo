import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";

/**
 * Inbox draws Pinned and its main list as one drag list, split by the Workspaces header, so a row
 * can be dragged across the header: up into Pinned to pin it where it lands, or down out of it to
 * unpin it. The headers and Show more rows are items too; they never start a drag, but rows move
 * past them.
 */
export type InboxListItem =
  | { kind: "pinnedHeader" }
  | { kind: "pinned"; workspace: SidebarWorkspaceEntry }
  | { kind: "pinnedToggle" }
  | { kind: "workspacesHeader" }
  | { kind: "row"; workspace: SidebarWorkspaceEntry }
  | { kind: "rowsToggle" };

const PINNED_HEADER_KEY = "inbox-list:pinned-header";
const PINNED_TOGGLE_KEY = "inbox-list:pinned-toggle";
const WORKSPACES_HEADER_KEY = "inbox-list:workspaces-header";
const ROWS_TOGGLE_KEY = "inbox-list:rows-toggle";

/** A workspace is pinned or not, never both, so its key alone names its item in either half. */
export function inboxListItemKey(item: InboxListItem): string {
  switch (item.kind) {
    case "pinnedHeader":
      return PINNED_HEADER_KEY;
    case "pinnedToggle":
      return PINNED_TOGGLE_KEY;
    case "workspacesHeader":
      return WORKSPACES_HEADER_KEY;
    case "rowsToggle":
      return ROWS_TOGGLE_KEY;
    case "pinned":
    case "row":
      return item.workspace.workspaceKey;
  }
}

export function buildInboxListItems(input: {
  /**
   * Every pinned row on screen, the open one Show less keeps included, in display order. Only
   * the open workspace while Pinned is folded.
   */
  pinned: readonly SidebarWorkspaceEntry[];
  /** Whether anything is pinned at all; the Pinned header shows only then. */
  hasPinned: boolean;
  pinnedCollapsed: boolean;
  canTogglePinned: boolean;
  rows: readonly SidebarWorkspaceEntry[];
  canToggleRows: boolean;
}): InboxListItem[] {
  const items: InboxListItem[] = [];
  if (input.hasPinned) {
    items.push({ kind: "pinnedHeader" });
    // A folded Pinned still keeps the open workspace under its header, so `pinned` holds that
    // one row then; its Show more stays hidden.
    for (const workspace of input.pinned) items.push({ kind: "pinned", workspace });
    if (!input.pinnedCollapsed && input.canTogglePinned) items.push({ kind: "pinnedToggle" });
  }
  items.push({ kind: "workspacesHeader" });
  for (const workspace of input.rows) items.push({ kind: "row", workspace });
  if (input.canToggleRows) items.push({ kind: "rowsToggle" });
  return items;
}

export type InboxDrop =
  /** Pin the row, at this place in the pinned order. */
  | { kind: "pin"; workspace: SidebarWorkspaceEntry; pinnedOrder: SidebarWorkspaceEntry[] }
  | { kind: "unpin"; workspace: SidebarWorkspaceEntry }
  | { kind: "reorderPinned"; pinnedOrder: SidebarWorkspaceEntry[] }
  /** The main list follows the sort, so a row moved within it goes back where it was. */
  | { kind: "none" };

/** What a drop means, read from where the moved row landed relative to the Workspaces header. */
export function resolveInboxDrop(input: {
  items: readonly InboxListItem[];
  movedKey: string;
  canPin: (workspace: SidebarWorkspaceEntry) => boolean;
}): InboxDrop {
  const { items, movedKey } = input;
  const headerIndex = items.findIndex((item) => item.kind === "workspacesHeader");
  const movedIndex = items.findIndex((item) => inboxListItemKey(item) === movedKey);
  if (headerIndex < 0 || movedIndex < 0) return { kind: "none" };
  const moved = items[movedIndex];
  const landedInPinned = movedIndex < headerIndex;
  const pinnedOrder = items
    .slice(0, headerIndex)
    .flatMap((item) => (item.kind === "pinned" || item.kind === "row" ? [item.workspace] : []));

  if (moved.kind === "row") {
    if (!landedInPinned || !input.canPin(moved.workspace)) return { kind: "none" };
    return { kind: "pin", workspace: moved.workspace, pinnedOrder };
  }
  if (moved.kind === "pinned") {
    if (!landedInPinned) return { kind: "unpin", workspace: moved.workspace };
    return { kind: "reorderPinned", pinnedOrder };
  }
  return { kind: "none" };
}

/**
 * Keeps the list in the order it was dropped in until the host confirms the pin change, so the
 * row does not jump back across the header and then forward again. Returns null once the held
 * order no longer fits the items, which is when it has nothing left to stand in for.
 */
export function arrangeInboxItems(
  items: readonly InboxListItem[],
  heldKeys: readonly string[],
): InboxListItem[] | null {
  if (items.length !== heldKeys.length) return null;
  const byKey = new Map(items.map((item) => [inboxListItemKey(item), item]));
  const arranged: InboxListItem[] = [];
  for (const key of heldKeys) {
    const item = byKey.get(key);
    if (!item) return null;
    arranged.push(item);
  }
  return arranged;
}
