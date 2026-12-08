import { describe, expect, it } from "vitest";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import {
  arrangeInboxItems,
  buildInboxListItems,
  inboxListItemKey,
  resolveInboxDrop,
  type InboxListItem,
} from "./inbox-pin-drop";

function workspace(key: string): SidebarWorkspaceEntry {
  return { workspaceKey: key, serverId: "host", workspaceId: key } as SidebarWorkspaceEntry;
}

const a = workspace("host:a");
const b = workspace("host:b");
const c = workspace("host:c");
const d = workspace("host:d");

function items(input: Partial<Parameters<typeof buildInboxListItems>[0]> = {}) {
  return buildInboxListItems({
    pinned: [a, b],
    hasPinned: true,
    pinnedCollapsed: false,
    canTogglePinned: false,
    rows: [c, d],
    canToggleRows: false,
    ...input,
  });
}

function keys(list: readonly InboxListItem[]) {
  return list.map(inboxListItemKey);
}

/** Moves one item to a new index, as a drag would. */
function move(list: readonly InboxListItem[], key: string, to: number): InboxListItem[] {
  const next = list.filter((item) => inboxListItemKey(item) !== key);
  const item = list.find((entry) => inboxListItemKey(entry) === key);
  if (!item) throw new Error(`no item ${key}`);
  next.splice(to, 0, item);
  return next;
}

const canPin = () => true;

describe("buildInboxListItems", () => {
  it("puts Pinned and its rows above the Workspaces header", () => {
    expect(keys(items())).toEqual([
      "inbox-list:pinned-header",
      "host:a",
      "host:b",
      "inbox-list:workspaces-header",
      "host:c",
      "host:d",
    ]);
  });

  it("leaves the Pinned header out when nothing is pinned", () => {
    expect(keys(items({ pinned: [], hasPinned: false }))).toEqual([
      "inbox-list:workspaces-header",
      "host:c",
      "host:d",
    ]);
  });

  it("keeps the header but drops the rows of a folded Pinned", () => {
    expect(keys(items({ pinnedCollapsed: true, pinned: [] }))).toEqual([
      "inbox-list:pinned-header",
      "inbox-list:workspaces-header",
      "host:c",
      "host:d",
    ]);
  });

  it("keeps the open workspace under a folded Pinned", () => {
    expect(keys(items({ pinnedCollapsed: true, pinned: [b], canTogglePinned: true }))).toEqual([
      "inbox-list:pinned-header",
      "host:b",
      "inbox-list:workspaces-header",
      "host:c",
      "host:d",
    ]);
  });

  it("adds the Show more rows after each half", () => {
    expect(keys(items({ canTogglePinned: true, canToggleRows: true }))).toEqual([
      "inbox-list:pinned-header",
      "host:a",
      "host:b",
      "inbox-list:pinned-toggle",
      "inbox-list:workspaces-header",
      "host:c",
      "host:d",
      "inbox-list:rows-toggle",
    ]);
  });
});

describe("resolveInboxDrop", () => {
  it("pins a row dropped above the Workspaces header, where it landed", () => {
    const dropped = move(items(), "host:d", 2);
    expect(resolveInboxDrop({ items: dropped, movedKey: "host:d", canPin })).toEqual({
      kind: "pin",
      workspace: d,
      pinnedOrder: [a, d, b],
    });
  });

  it("pins into an empty Pinned by dropping above the Workspaces header", () => {
    const dropped = move(items({ pinned: [], hasPinned: false }), "host:c", 0);
    expect(resolveInboxDrop({ items: dropped, movedKey: "host:c", canPin })).toEqual({
      kind: "pin",
      workspace: c,
      pinnedOrder: [c],
    });
  });

  it("pins into a folded Pinned", () => {
    const dropped = move(items({ pinnedCollapsed: true, pinned: [] }), "host:c", 1);
    expect(resolveInboxDrop({ items: dropped, movedKey: "host:c", canPin })).toMatchObject({
      kind: "pin",
      workspace: c,
    });
  });

  it("leaves a row on a host without pinning where it was", () => {
    const dropped = move(items(), "host:d", 1);
    expect(resolveInboxDrop({ items: dropped, movedKey: "host:d", canPin: () => false })).toEqual({
      kind: "none",
    });
  });

  it("ignores a row moved within the main list, which follows the sort", () => {
    const dropped = move(items(), "host:d", 4);
    expect(resolveInboxDrop({ items: dropped, movedKey: "host:d", canPin })).toEqual({
      kind: "none",
    });
  });

  it("unpins a pinned row dropped below the Workspaces header", () => {
    const dropped = move(items(), "host:a", 4);
    expect(resolveInboxDrop({ items: dropped, movedKey: "host:a", canPin })).toEqual({
      kind: "unpin",
      workspace: a,
    });
  });

  it("reorders Pinned when a pinned row stays above the header", () => {
    const dropped = move(items(), "host:b", 1);
    expect(resolveInboxDrop({ items: dropped, movedKey: "host:b", canPin })).toEqual({
      kind: "reorderPinned",
      pinnedOrder: [b, a],
    });
  });

  it("does nothing for a header or Show more row", () => {
    const list = items({ canToggleRows: true });
    expect(resolveInboxDrop({ items: list, movedKey: "inbox-list:rows-toggle", canPin })).toEqual({
      kind: "none",
    });
  });
});

describe("arrangeInboxItems", () => {
  it("holds the dropped order while the host catches up, then lets go", () => {
    const before = items();
    const dropped = keys(move(before, "host:d", 2));
    expect(keys(arrangeInboxItems(before, dropped) ?? [])).toEqual(dropped);

    // The host pinned it: same keys, d now a pinned item. The held order still fits.
    const confirmed = items({ pinned: [a, d, b], rows: [c] });
    expect(arrangeInboxItems(confirmed, dropped)?.map((item) => item.kind)).toEqual([
      "pinnedHeader",
      "pinned",
      "pinned",
      "pinned",
      "workspacesHeader",
      "row",
    ]);
  });

  it("gives up once a row comes or goes", () => {
    const dropped = keys(move(items(), "host:d", 2));
    expect(arrangeInboxItems(items({ rows: [c] }), dropped)).toBeNull();
  });
});
