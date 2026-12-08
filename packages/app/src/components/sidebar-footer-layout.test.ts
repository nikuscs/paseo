import { describe, expect, it } from "vitest";
import {
  resolveSidebarFooterLayout,
  resolveSidebarFooterRow,
  SIDEBAR_FOOTER_ACTIONS,
} from "@/components/sidebar-footer-layout";
import type { SidebarFooterIconId, SidebarListItem } from "@/sidebar-nav/model";
import { DEFAULT_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH } from "@/stores/panel-store";

const TOUCH = 44;
const POINTER = 28;
const ROW_PADDING = 8;

function layout(rowWidth: number, controlSize: number) {
  return resolveSidebarFooterLayout({
    rowWidth,
    controlSize,
    rowPadding: ROW_PADDING,
    actions: SIDEBAR_FOOTER_ACTIONS,
  });
}

describe("sidebar footer layout", () => {
  it("keeps every action inline at the default width with either sizing", () => {
    for (const controlSize of [TOUCH, POINTER]) {
      expect(layout(DEFAULT_SIDEBAR_WIDTH, controlSize)).toEqual({
        inline: ["add-project", "usage", "hosts", "help", "settings"],
        overflow: [],
      });
    }
  });

  it("keeps every action inline at the minimum width with pointer sizing", () => {
    expect(layout(MIN_SIDEBAR_WIDTH, POINTER).overflow).toEqual([]);
  });

  // The iPhone Duo report: the folded sidebar column is about the minimum width, and touch
  // sizing makes five 44pt buttons plus padding 236pt wide.
  it("moves Help and Usage behind the caret at the minimum width with touch sizing", () => {
    expect(layout(MIN_SIDEBAR_WIDTH, TOUCH)).toEqual({
      inline: ["add-project", "hosts", "settings"],
      overflow: ["usage", "help"],
    });
  });

  it("keeps Settings and Add project inline longest", () => {
    // Three slots: two actions and the caret.
    expect(layout(3 * TOUCH + 2 * ROW_PADDING, TOUCH)).toEqual({
      inline: ["add-project", "settings"],
      overflow: ["usage", "hosts", "help"],
    });
    // Two slots: Settings and the caret.
    expect(layout(2 * TOUCH + 2 * ROW_PADDING, TOUCH)).toEqual({
      inline: ["settings"],
      overflow: ["add-project", "usage", "hosts", "help"],
    });
  });

  it("puts everything behind the caret when only the caret fits", () => {
    expect(layout(TOUCH + 2 * ROW_PADDING - 10, TOUCH)).toEqual({
      inline: [],
      overflow: ["add-project", "usage", "hosts", "help", "settings"],
    });
  });

  it("fits all five actions exactly at their combined width", () => {
    const exact = 5 * TOUCH + 2 * ROW_PADDING;
    expect(layout(exact, TOUCH).overflow).toEqual([]);
    // Browser layout rounds a little below the exact width.
    expect(layout(exact - 0.4, TOUCH).overflow).toEqual([]);
    expect(layout(exact - 1, TOUCH).overflow).toEqual(["usage", "help"]);
  });

  it("only places the actions it is given", () => {
    expect(
      resolveSidebarFooterLayout({
        rowWidth: 3 * TOUCH + 2 * ROW_PADDING,
        controlSize: TOUCH,
        rowPadding: ROW_PADDING,
        actions: ["add-project", "hosts", "settings"],
      }),
    ).toEqual({ inline: ["add-project", "hosts", "settings"], overflow: [] });
  });

  // Laying out against a guessed width would paint a clipped row for a frame on narrow sidebars.
  it("places nothing before the row has been measured", () => {
    for (const controlSize of [TOUCH, POINTER]) {
      expect(layout(0, controlSize)).toEqual({ inline: [], overflow: [] });
    }
  });

  describe("with plugin icons", () => {
    const sync = "plugin:sync:status";
    const notes = "plugin:notes:inbox";
    const actions = ["add-project", "usage", "hosts", sync, notes, "help", "settings"];

    function pluginLayout(slots: number) {
      return resolveSidebarFooterLayout({
        rowWidth: slots * TOUCH + 2 * ROW_PADDING,
        controlSize: TOUCH,
        rowPadding: ROW_PADDING,
        actions,
      });
    }

    it("keeps plugin icons inline in row order when everything fits", () => {
      expect(pluginLayout(7)).toEqual({ inline: actions, overflow: [] });
    });

    it("moves Help behind the caret first, then plugin icons from the end", () => {
      expect(pluginLayout(6)).toEqual({
        inline: ["add-project", "usage", "hosts", sync, "settings"],
        overflow: [notes, "help"],
      });
      expect(pluginLayout(5)).toEqual({
        inline: ["add-project", "usage", "hosts", "settings"],
        overflow: [sync, notes, "help"],
      });
    });

    it("gives up plugin icons before any built-in but Help", () => {
      expect(pluginLayout(4)).toEqual({
        inline: ["add-project", "hosts", "settings"],
        overflow: ["usage", sync, notes, "help"],
      });
    });
  });
});

describe("resolveSidebarFooterRow", () => {
  interface Group {
    id: string;
  }
  interface Entry {
    id: string;
    button: { visible: boolean };
  }

  const entries = new Map<string, Entry>([
    ["plugin:sync:status", { id: "sync", button: { visible: true } }],
    ["plugin:notes:inbox", { id: "notes", button: { visible: false } }],
  ]);

  function row(items: SidebarListItem<SidebarFooterIconId, Group>[], usageItemShown = false) {
    return resolveSidebarFooterRow<Group, Entry>({
      items,
      usageItemShown,
      selectPluginIcon: (group) => {
        const entry = entries.get(group.id);
        if (!entry) throw new Error(`No entry for ${group.id}`);
        return entry;
      },
    });
  }

  it("lists visible icons in the user's order and always ends with Settings", () => {
    const result = row([
      { kind: "builtin", key: "hosts", id: "hosts", visible: true },
      {
        kind: "plugin",
        key: "plugin:sync:status",
        group: { id: "plugin:sync:status" },
        visible: true,
      },
      { kind: "builtin", key: "add-project", id: "add-project", visible: true },
      { kind: "builtin", key: "usage", id: "usage", visible: false },
      { kind: "builtin", key: "help", id: "help", visible: true },
    ]);
    expect(result.actions).toEqual([
      "hosts",
      "plugin:sync:status",
      "add-project",
      "help",
      "settings",
    ]);
    expect(result.pluginIcons.get("plugin:sync:status")?.id).toBe("sync");
  });

  it("keeps Settings when the user hides everything else", () => {
    expect(
      row([
        { kind: "builtin", key: "add-project", id: "add-project", visible: false },
        { kind: "builtin", key: "help", id: "help", visible: false },
      ]).actions,
    ).toEqual(["settings"]);
  });

  it("drops a plugin icon that the user hid or that hides itself", () => {
    const result = row([
      {
        kind: "plugin",
        key: "plugin:sync:status",
        group: { id: "plugin:sync:status" },
        visible: false,
      },
      {
        kind: "plugin",
        key: "plugin:notes:inbox",
        group: { id: "plugin:notes:inbox" },
        visible: true,
      },
    ]);
    expect(result.actions).toEqual(["settings"]);
    expect(result.pluginIcons.size).toBe(0);
  });

  const defaultIcons: SidebarListItem<SidebarFooterIconId, Group>[] = [
    { kind: "builtin", key: "add-project", id: "add-project", visible: true },
    { kind: "builtin", key: "usage", id: "usage", visible: true },
    { kind: "builtin", key: "hosts", id: "hosts", visible: true },
    { kind: "builtin", key: "help", id: "help", visible: true },
  ];

  it("leaves Usage off the icon row while the sidebar Usage item opens it", () => {
    expect(row(defaultIcons, true).actions).toEqual(["add-project", "hosts", "help", "settings"]);
  });

  it("keeps the Usage icon when the sidebar Usage item is off", () => {
    expect(row(defaultIcons, false).actions).toEqual([...SIDEBAR_FOOTER_ACTIONS]);
  });
});
