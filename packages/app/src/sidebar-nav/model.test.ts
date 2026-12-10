import { describe, expect, it } from "vitest";
import type { PluginSidebarFooterIconGroup, PluginSidebarGroup } from "@/plugins/sidebar-groups";
import {
  builtinSidebarNavShortcutAction,
  moveSidebarNavItem,
  PINNED_SIDEBAR_FOOTER_ICON_ID,
  pluginSidebarNavKey,
  resolveSidebarFooterIcons,
  resolveSidebarNavItems,
  setSidebarNavItemVisible,
  sidebarFooterIconShortcutAction,
  splitCompactSidebarNav,
  type SidebarNavPreference,
} from "./model";

function group(pluginId: string, contributionId: string): PluginSidebarGroup {
  return {
    kind: "item",
    key: `${pluginId}/sidebar/${contributionId}`,
    pluginId,
    contributionId,
    title: contributionId,
    targets: [],
  };
}

const kanban = group("kanban", "board");
const notes = group("notes", "inbox");
const kanbanKey = pluginSidebarNavKey(kanban);
const notesKey = pluginSidebarNavKey(notes);

function summarize(items: readonly SidebarNavPreference[]): SidebarNavPreference[] {
  return items.map(({ key, visible }) => ({ key, visible }));
}

describe("resolveSidebarNavItems", () => {
  it("yields builtins then plugins, all visible, when nothing is stored", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [kanban, notes],
      preferences: [],
    });

    expect(summarize(items)).toEqual([
      { key: "new-workspace", visible: true },
      { key: "new-agent", visible: true },
      { key: "search", visible: true },
      { key: "schedules", visible: true },
      { key: kanbanKey, visible: true },
      { key: notesKey, visible: true },
    ]);
    expect(items[4]).toEqual({ kind: "plugin", key: kanbanKey, group: kanban, visible: true });
    expect(items[0]).toEqual({
      kind: "builtin",
      key: "new-workspace",
      id: "new-workspace",
      visible: true,
    });
  });

  it("keeps the stored order and appends newly available items as visible", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [notes, kanban],
      preferences: [
        { key: kanbanKey, visible: false },
        { key: "schedules", visible: true },
        { key: "new-workspace", visible: false },
      ],
    });

    expect(summarize(items)).toEqual([
      { key: kanbanKey, visible: false },
      { key: "schedules", visible: true },
      { key: "new-workspace", visible: false },
      { key: "new-agent", visible: true },
      { key: "search", visible: true },
      { key: notesKey, visible: true },
    ]);
  });

  it("shows a built-in added by an update to a stored list, visible, after the stored items", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [],
      preferences: [
        { key: "new-workspace", visible: true },
        { key: "search", visible: false },
        { key: "schedules", visible: true },
      ],
    });

    expect(summarize(items)).toEqual([
      { key: "new-workspace", visible: true },
      { key: "search", visible: false },
      { key: "schedules", visible: true },
      { key: "new-agent", visible: true },
    ]);
  });

  it("skips keys that are unknown, retired, or not currently available", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [],
      preferences: [
        { key: notesKey, visible: false },
        { key: "bogus", visible: true },
        { key: "history", visible: false },
        { key: "schedules", visible: true },
      ],
    });

    expect(items.map((item) => item.key)).toEqual([
      "schedules",
      "new-workspace",
      "new-agent",
      "search",
    ]);
  });

  it("lets the first of duplicate keys win", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [],
      preferences: [
        { key: "schedules", visible: false },
        { key: "schedules", visible: true },
      ],
    });

    expect(summarize(items)).toEqual([
      { key: "schedules", visible: false },
      { key: "new-workspace", visible: true },
      { key: "new-agent", visible: true },
      { key: "search", visible: true },
    ]);
  });
});

describe("resolveSidebarNavItems for the Usage item", () => {
  it("shows the Usage item by default and honors an explicit off choice", () => {
    const resolve = (preferences: SidebarNavPreference[]) =>
      summarize(resolveSidebarNavItems({ section: "footer", pluginGroups: [], preferences }));

    expect(resolve([])).toEqual([{ key: "usage", visible: true }]);
    expect(resolve([{ key: "usage", visible: false }])).toEqual([{ key: "usage", visible: false }]);
  });
});

describe("setSidebarNavItemVisible", () => {
  it("toggles one item and writes the full resolved order", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [kanban],
      preferences: [],
    });

    const next = setSidebarNavItemVisible({ items, key: "search", visible: false, previous: [] });

    expect(next).toEqual([
      { key: "new-workspace", visible: true },
      { key: "new-agent", visible: true },
      { key: "search", visible: false },
      { key: "schedules", visible: true },
      { key: kanbanKey, visible: true },
    ]);
  });

  it("carries preferences for unavailable plugins through an unrelated edit", () => {
    const previous: SidebarNavPreference[] = [
      { key: notesKey, visible: false },
      { key: "schedules", visible: true },
    ];
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [],
      preferences: previous,
    });

    const next = setSidebarNavItemVisible({ items, key: "schedules", visible: false, previous });

    expect(next).toEqual([
      { key: notesKey, visible: false },
      { key: "schedules", visible: false },
      { key: "new-workspace", visible: true },
      { key: "new-agent", visible: true },
      { key: "search", visible: true },
    ]);
  });

  it("keeps an unavailable plugin in its configured position", () => {
    const previous: SidebarNavPreference[] = [
      { key: "new-workspace", visible: true },
      { key: notesKey, visible: false },
      { key: "search", visible: true },
      { key: "schedules", visible: true },
    ];
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [],
      preferences: previous,
    });

    const next = setSidebarNavItemVisible({ items, key: "search", visible: false, previous });

    expect(next).toEqual([
      { key: "new-workspace", visible: true },
      { key: notesKey, visible: false },
      { key: "search", visible: false },
      { key: "schedules", visible: true },
      { key: "new-agent", visible: true },
    ]);
    expect(
      summarize(
        resolveSidebarNavItems({
          section: "header",
          pluginGroups: [notes],
          preferences: next,
        }),
      ),
    ).toEqual(next);
  });

  it("returns the normalized list unchanged for an unknown key", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [],
      preferences: [],
    });

    const next = setSidebarNavItemVisible({ items, key: "bogus", visible: false, previous: [] });

    expect(next).toEqual(summarize(items));
  });
});

describe("moveSidebarNavItem", () => {
  const items = resolveSidebarNavItems({
    section: "header",
    pluginGroups: [kanban],
    preferences: [],
  });
  const among = items.map((item) => item.key);

  it("moves an item up", () => {
    const next = moveSidebarNavItem({ items, among, key: "search", direction: "up", previous: [] });

    expect(next.map((preference) => preference.key)).toEqual([
      "new-workspace",
      "search",
      "new-agent",
      "schedules",
      kanbanKey,
    ]);
  });

  it("moves an item down", () => {
    const next = moveSidebarNavItem({
      items,
      among,
      key: "schedules",
      direction: "down",
      previous: [],
    });

    expect(next.map((preference) => preference.key)).toEqual([
      "new-workspace",
      "new-agent",
      "search",
      kanbanKey,
      "schedules",
    ]);
  });

  it("leaves the order alone at the boundaries", () => {
    const first = moveSidebarNavItem({
      items,
      among,
      key: "new-workspace",
      direction: "up",
      previous: [],
    });
    const last = moveSidebarNavItem({
      items,
      among,
      key: kanbanKey,
      direction: "down",
      previous: [],
    });

    expect(first).toEqual(summarize(items));
    expect(last).toEqual(summarize(items));
  });

  it("returns the normalized list unchanged for an unknown key", () => {
    const next = moveSidebarNavItem({
      items,
      among,
      key: "bogus",
      direction: "down",
      previous: [],
    });

    expect(next).toEqual(summarize(items));
  });

  it("swaps with the neighbour among the given keys and leaves the rest in place", () => {
    const withNotes = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [kanban, notes],
      preferences: [
        { key: "new-workspace", visible: true },
        { key: kanbanKey, visible: true },
        { key: "search", visible: true },
        { key: notesKey, visible: true },
        { key: "schedules", visible: true },
      ],
    });

    const next = moveSidebarNavItem({
      items: withNotes,
      among: [kanbanKey, notesKey],
      key: notesKey,
      direction: "up",
      previous: [],
    });

    expect(next.map((preference) => preference.key)).toEqual([
      "new-workspace",
      notesKey,
      "search",
      kanbanKey,
      "schedules",
      // The fork's New agent built-in has no stored entry, so it follows the stored ones.
      "new-agent",
    ]);
  });

  it("drops duplicate carried-over keys", () => {
    const previous: SidebarNavPreference[] = [
      { key: notesKey, visible: false },
      { key: notesKey, visible: true },
    ];

    const next = moveSidebarNavItem({ items, among, key: "schedules", direction: "up", previous });

    expect(next.filter((preference) => preference.key === notesKey)).toEqual([
      { key: notesKey, visible: false },
    ]);
  });
});

describe("builtinSidebarNavShortcutAction", () => {
  it("maps only the builtins that have a keyboard shortcut", () => {
    expect(builtinSidebarNavShortcutAction("new-workspace")).toBe("paseo/workspace.new");
    expect(builtinSidebarNavShortcutAction("search")).toBe("paseo/command-center.toggle");
    expect(builtinSidebarNavShortcutAction("schedules")).toBeNull();
  });
});

describe("footer section", () => {
  const sync = group("sync", "status");
  const syncKey = pluginSidebarNavKey(sync);

  it("resolves the Usage item first, then plugin rows", () => {
    const items = resolveSidebarNavItems({
      section: "footer",
      pluginGroups: [sync],
      preferences: [],
    });

    expect(summarize(items)).toEqual([
      { key: "usage", visible: true },
      { key: syncKey, visible: true },
    ]);
  });

  it("ignores header built-ins stored in footer preferences", () => {
    const items = resolveSidebarNavItems({
      section: "footer",
      pluginGroups: [],
      preferences: [{ key: "schedules", visible: false }],
    });

    expect(summarize(items)).toEqual([{ key: "usage", visible: true }]);
  });

  it("ignores the footer icons, which are a list of their own", () => {
    const items = resolveSidebarNavItems({
      section: "footer",
      pluginGroups: [sync],
      preferences: [
        { key: "add-project", visible: false },
        { key: "hosts", visible: false },
        { key: "import", visible: false },
        { key: "help", visible: false },
        { key: syncKey, visible: true },
        { key: "usage", visible: false },
      ],
    });

    expect(summarize(items)).toEqual([
      { key: syncKey, visible: true },
      { key: "usage", visible: false },
    ]);
  });

  it("moves and shows footer rows while keeping an unavailable plugin's entry", () => {
    const notesPreference = { key: notesKey, visible: false };
    const previous: SidebarNavPreference[] = [notesPreference];
    const items = resolveSidebarNavItems({
      section: "footer",
      pluginGroups: [sync],
      preferences: previous,
    });

    const moved = moveSidebarNavItem({
      items,
      among: items.map((item) => item.key),
      key: syncKey,
      direction: "up",
      previous,
    });
    const shown = setSidebarNavItemVisible({
      items: resolveSidebarNavItems({
        section: "footer",
        pluginGroups: [sync],
        preferences: moved,
      }),
      key: "usage",
      visible: true,
      previous: moved,
    });

    expect(shown).toEqual([
      notesPreference,
      { key: syncKey, visible: true },
      { key: "usage", visible: true },
    ]);
  });
});

describe("footer icons", () => {
  function iconGroup(pluginId: string, contributionId: string): PluginSidebarFooterIconGroup {
    return { pluginId, contributionId, title: contributionId, targets: [] };
  }

  const sync = iconGroup("sync", "status");
  const syncKey = pluginSidebarNavKey(sync);
  const isMovable = (item: SidebarNavPreference) => item.key !== PINNED_SIDEBAR_FOOTER_ICON_ID;

  it("resolves the built-in icons, then plugin icons, all visible, and never lists Settings", () => {
    const items = resolveSidebarFooterIcons({ pluginGroups: [sync], preferences: [] });

    expect(summarize(items)).toEqual([
      { key: "add-project", visible: true },
      { key: "usage", visible: true },
      { key: "hosts", visible: true },
      { key: "help", visible: true },
      { key: syncKey, visible: true },
    ]);
    expect(items[4]).toEqual({ kind: "plugin", key: syncKey, group: sync, visible: true });
  });

  it("ignores Settings and the footer rows' keys stored in its preferences", () => {
    const items = resolveSidebarFooterIcons({
      pluginGroups: [],
      preferences: [
        { key: "settings", visible: false },
        { key: "history", visible: false },
        { key: "hosts", visible: false },
      ],
    });

    expect(summarize(items)).toEqual([
      { key: "hosts", visible: false },
      { key: "add-project", visible: true },
      { key: "usage", visible: true },
      { key: "help", visible: true },
    ]);
  });

  it("keys plugin icons like plugin sidebar items", () => {
    expect(syncKey).toBe("plugin:sync:status");
  });

  it("moves an icon past pinned Help as if Help were not there", () => {
    const previous: SidebarNavPreference[] = [];
    const items = resolveSidebarFooterIcons({ pluginGroups: [sync], preferences: previous });

    const moved = moveSidebarNavItem({
      items: items.filter(isMovable),
      key: syncKey,
      direction: "up",
      previous,
    });

    expect(
      summarize(resolveSidebarFooterIcons({ pluginGroups: [sync], preferences: moved })).filter(
        isMovable,
      ),
    ).toEqual([
      { key: "add-project", visible: true },
      { key: "usage", visible: true },
      { key: syncKey, visible: true },
      { key: "hosts", visible: true },
    ]);
  });

  it("hides Help and a plugin icon, and keeps an unavailable plugin's entry", () => {
    const notesPreference = { key: "plugin:notes:inbox", visible: false };
    const previous: SidebarNavPreference[] = [notesPreference];
    const items = resolveSidebarFooterIcons({ pluginGroups: [sync], preferences: previous });

    const hidden = setSidebarNavItemVisible({
      items,
      key: PINNED_SIDEBAR_FOOTER_ICON_ID,
      visible: false,
      previous,
    });
    const both = setSidebarNavItemVisible({
      items: resolveSidebarFooterIcons({ pluginGroups: [sync], preferences: hidden }),
      key: syncKey,
      visible: false,
      previous: hidden,
    });

    expect(both).toEqual([
      notesPreference,
      { key: "add-project", visible: true },
      { key: "usage", visible: true },
      { key: "hosts", visible: true },
      { key: "help", visible: false },
      { key: syncKey, visible: false },
    ]);
  });

  it("keeps Add project's shortcut badge in Settings", () => {
    expect(sidebarFooterIconShortcutAction("add-project")).toBe("paseo/project.open");
    expect(sidebarFooterIconShortcutAction("hosts")).toBeNull();
  });
});

describe("splitCompactSidebarNav", () => {
  const legacy: PluginSidebarGroup = {
    kind: "legacy",
    key: "kanban/legacy",
    pluginId: "kanban",
    contributionId: "legacy",
    title: "Legacy",
    icon: "Blocks",
    targets: [],
  };

  it("draws Search apart, icon items in the user's order, and icon-less plugin items as rows", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [kanban, legacy],
      preferences: [
        { key: "schedules", visible: true },
        { key: pluginSidebarNavKey(legacy), visible: true },
        { key: "search", visible: true },
        { key: kanbanKey, visible: true },
        { key: "new-workspace", visible: true },
        { key: "history", visible: false },
      ],
    }).filter((item) => item.visible);

    const nav = splitCompactSidebarNav(items);

    expect(nav.search).toBe(true);
    expect(nav.icons.map((item) => item.key)).toEqual([
      "schedules",
      pluginSidebarNavKey(legacy),
      "new-workspace",
      "new-agent",
    ]);
    expect(nav.rows.map((item) => item.key)).toEqual([kanbanKey]);
  });

  it("leaves Search out when it is hidden", () => {
    const items = resolveSidebarNavItems({
      section: "header",
      pluginGroups: [],
      preferences: [{ key: "search", visible: false }],
    }).filter((item) => item.visible);

    const nav = splitCompactSidebarNav(items);

    expect(nav.search).toBe(false);
    expect(nav.icons.map((item) => item.key)).toEqual(["new-workspace", "new-agent", "schedules"]);
  });
});
