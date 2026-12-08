import type { SidebarFooterIconId, SidebarListItem } from "@/sidebar-nav/model";

/** The sidebar footer's built-in icons in their default row order. Settings always ends the row. */
export const SIDEBAR_FOOTER_ACTIONS = [
  "add-project",
  "usage",
  "hosts",
  "help",
  "settings",
] as const;

export type SidebarFooterBuiltinAction = (typeof SIDEBAR_FOOTER_ACTIONS)[number];

/**
 * A footer icon: a built-in, or a plugin icon by its preference key (`plugin:<pluginId>:<id>`).
 */
export type SidebarFooterAction = string;

export function isSidebarFooterBuiltinAction(
  action: SidebarFooterAction,
): action is SidebarFooterBuiltinAction {
  return SIDEBAR_FOOTER_ACTIONS.some((builtin) => builtin === action);
}

/**
 * The order actions keep their place in a row too narrow for all of them. Plugin icons rank
 * between Usage and Help, in row order among themselves.
 */
const KEEP_ORDER: readonly SidebarFooterBuiltinAction[] = [
  "settings",
  "add-project",
  "hosts",
  "usage",
  "help",
];
const PLUGIN_KEEP_RANK = KEEP_ORDER.indexOf("usage") + 0.5;

function keepRank(action: SidebarFooterAction): number {
  return isSidebarFooterBuiltinAction(action) ? KEEP_ORDER.indexOf(action) : PLUGIN_KEEP_RANK;
}

/** Measured widths land a hair under the exact sum of their parts. */
const MEASUREMENT_TOLERANCE = 0.5;

export interface SidebarFooterLayout<Action extends SidebarFooterAction = SidebarFooterAction> {
  /** Actions drawn in the row, in row order. */
  inline: Action[];
  /** Actions behind the overflow caret, in row order. Empty when everything fits. */
  overflow: Action[];
}

/**
 * Splits the footer's actions between the row and the overflow menu. Buttons keep their full size;
 * when they don't all fit, the caret takes one slot and the actions that lose their place move
 * behind it: Help first, then plugin icons, and Settings last. Nothing is placed until the row has a
 * measured width.
 */
export function resolveSidebarFooterLayout<Action extends SidebarFooterAction>(input: {
  rowWidth: number;
  controlSize: number;
  rowPadding: number;
  actions: readonly Action[];
}): SidebarFooterLayout<Action> {
  const { rowWidth, controlSize, rowPadding, actions } = input;
  // An unmeasured row stays empty: any guess would paint a clipped row for a frame on a narrow
  // sidebar before the real width arrives.
  if (rowWidth <= 0) {
    return { inline: [], overflow: [] };
  }
  const slots = Math.floor(
    (rowWidth - rowPadding * 2 + MEASUREMENT_TOLERANCE) / Math.max(controlSize, 1),
  );
  if (slots >= actions.length) {
    return { inline: [...actions], overflow: [] };
  }
  const inlineCount = Math.max(slots - 1, 0);
  // Array sort is stable, so equal ranks (plugin icons) keep their row order.
  const kept = new Set(
    [...actions].sort((a, b) => keepRank(a) - keepRank(b)).slice(0, inlineCount),
  );
  return {
    inline: actions.filter((action) => kept.has(action)),
    overflow: actions.filter((action) => !kept.has(action)),
  };
}

export interface SidebarFooterRow<Entry> {
  /** Every icon the row shows, in row order, ending with Settings. */
  actions: SidebarFooterAction[];
  /** The registration each plugin icon in `actions` draws, by its key. */
  pluginIcons: Map<SidebarFooterAction, Entry>;
}

/**
 * The row's icons from the user's list: visible items in list order, then Settings, which is always
 * there. A plugin icon draws the registration `selectPluginIcon` picks, and drops out while that
 * registration hides itself. While the sidebar Usage item is on it is the way to Usage, so the row
 * leaves its own Usage icon out instead of offering a second one right below it.
 */
export function resolveSidebarFooterRow<
  Group,
  Entry extends { button: { visible: boolean } },
>(input: {
  items: readonly SidebarListItem<SidebarFooterIconId, Group>[];
  selectPluginIcon: (group: Group) => Entry;
  usageItemShown: boolean;
}): SidebarFooterRow<Entry> {
  const actions: SidebarFooterAction[] = [];
  const pluginIcons = new Map<SidebarFooterAction, Entry>();
  for (const item of input.items) {
    if (!item.visible) continue;
    if (item.kind === "builtin") {
      if (item.id === "usage" && input.usageItemShown) continue;
      actions.push(item.id);
      continue;
    }
    const entry = input.selectPluginIcon(item.group);
    if (!entry.button.visible) continue;
    pluginIcons.set(item.key, entry);
    actions.push(item.key);
  }
  actions.push("settings");
  return { actions, pluginIcons };
}
