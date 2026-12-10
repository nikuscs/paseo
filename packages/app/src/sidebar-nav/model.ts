import type { LucideIcon } from "lucide-react-native";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import CircleGauge from "lucide-react-native/icons/circle-gauge";
import Plus from "lucide-react-native/icons/plus";
import Search from "lucide-react-native/icons/search";
import SquarePen from "lucide-react-native/icons/square-pen";
import type { PluginSidebarFooterIconGroup, PluginSidebarGroup } from "@/plugins/sidebar-groups";
import type { PluginSidebarSection } from "@/plugins/types";

export type SidebarSection = PluginSidebarSection;

/**
 * Each section's built-in rows in their default order. The footer's bottom row of icons is its own
 * list, `SIDEBAR_FOOTER_ICON_IDS`.
 */
export const BUILTIN_SIDEBAR_ITEM_IDS = {
  header: ["new-workspace", "new-agent", "search", "schedules"],
  footer: ["usage"],
} as const satisfies Record<SidebarSection, readonly string[]>;

export type BuiltinSidebarItemId<Section extends SidebarSection = SidebarSection> =
  (typeof BUILTIN_SIDEBAR_ITEM_IDS)[Section][number];

export type BuiltinSidebarNavId = BuiltinSidebarItemId<"header">;

/** Persisted shape. Array order is the display order. */
export interface SidebarNavPreference {
  key: string;
  visible: boolean;
}

/** A built-in entry of a user-ordered sidebar list. */
interface BuiltinSidebarListItem<Id extends string> {
  kind: "builtin";
  key: Id;
  id: Id;
  visible: boolean;
}

/** A plugin contribution in a user-ordered sidebar list, coalesced across hosts as `group`. */
interface PluginSidebarListItem<Group> {
  kind: "plugin";
  key: string;
  group: Group;
  visible: boolean;
}

export type SidebarListItem<Id extends string, Group> =
  | BuiltinSidebarListItem<Id>
  | PluginSidebarListItem<Group>;

export type BuiltinSidebarNavItem<Section extends SidebarSection = SidebarSection> =
  BuiltinSidebarListItem<BuiltinSidebarItemId<Section>>;

export type PluginSidebarNavItem = PluginSidebarListItem<PluginSidebarGroup>;

export type SidebarNavItem<Section extends SidebarSection = SidebarSection> = SidebarListItem<
  BuiltinSidebarItemId<Section>,
  PluginSidebarGroup
>;

/**
 * The footer's bottom row of icons in default order. Settings is not listed: it always ends the
 * row, so a phone without the keyboard shortcut can't lose its way into Settings.
 */
const SIDEBAR_FOOTER_ICON_IDS = ["add-project", "usage", "hosts", "help"] as const;

export type SidebarFooterIconId = (typeof SIDEBAR_FOOTER_ICON_IDS)[number];

/** Help and support keeps its place beside Settings at the row's right end: hideable, not movable. */
export const PINNED_SIDEBAR_FOOTER_ICON_ID = "help" satisfies SidebarFooterIconId;

export type SidebarFooterIconItem = SidebarListItem<
  SidebarFooterIconId,
  PluginSidebarFooterIconGroup
>;

const BUILTIN_LABEL_KEYS: Record<BuiltinSidebarItemId, string> = {
  "new-workspace": "sidebar.actions.newWorkspace",
  "new-agent": "workspace.tabs.actions.newAgent",
  search: "sidebar.sections.search",
  schedules: "sidebar.sections.schedules",
  usage: "sidebar.footer.usage",
};

export function builtinSidebarNavLabelKey(id: BuiltinSidebarItemId): string {
  return BUILTIN_LABEL_KEYS[id];
}

/** Each built-in's icon, wherever the item is drawn or named: the sidebar, More, and Settings. */
const BUILTIN_ICONS: Record<BuiltinSidebarItemId, LucideIcon> = {
  "new-workspace": Plus,
  "new-agent": SquarePen,
  search: Search,
  schedules: CalendarClock,
  usage: CircleGauge,
};

export function builtinSidebarNavIcon(id: BuiltinSidebarItemId): LucideIcon {
  return BUILTIN_ICONS[id];
}

/**
 * Action ids whose shortcut badge the builtins show, for the builtins that have one.
 * Both the sidebar row and the Appearance settings row read the badge from here so the
 * two never disagree about which shortcut belongs to which item.
 */
const BUILTIN_SHORTCUT_ACTIONS: Record<BuiltinSidebarItemId, string | null> = {
  "new-workspace": "paseo/workspace.new",
  "new-agent": null,
  search: "paseo/command-center.toggle",
  schedules: null,
  usage: null,
};

export function builtinSidebarNavShortcutAction(id: BuiltinSidebarItemId): string | null {
  return BUILTIN_SHORTCUT_ACTIONS[id];
}

const FOOTER_ICON_LABEL_KEYS: Record<SidebarFooterIconId, string> = {
  "add-project": "sidebar.actions.addProject",
  usage: "sidebar.footer.usage",
  hosts: "sidebar.actions.hosts",
  help: "sidebar.help.trigger",
};

export function sidebarFooterIconLabelKey(id: SidebarFooterIconId): string {
  return FOOTER_ICON_LABEL_KEYS[id];
}

/** Shortcut action ids for the footer icons that have one, shared by the row and its settings. */
const FOOTER_ICON_SHORTCUT_ACTIONS: Record<SidebarFooterIconId, string | null> = {
  "add-project": "paseo/project.open",
  usage: null,
  hosts: null,
  help: null,
};

export function sidebarFooterIconShortcutAction(id: SidebarFooterIconId): string | null {
  return FOOTER_ICON_SHORTCUT_ACTIONS[id];
}

/** The key a plugin contribution is stored under in every sidebar list preference. */
export function pluginSidebarNavKey(group: { pluginId: string; contributionId: string }): string {
  return `plugin:${group.pluginId}:${group.contributionId}`;
}

function isBuiltinId<Id extends string>(builtinIds: readonly Id[], key: string): key is Id {
  return builtinIds.some((id) => id === key);
}

export function isBuiltinSidebarItemId<Section extends SidebarSection>(
  section: Section,
  key: string,
): key is BuiltinSidebarItemId<Section> {
  const ids: readonly string[] = BUILTIN_SIDEBAR_ITEM_IDS[section];
  return ids.includes(key);
}

/**
 * A user-ordered list: stored entries first in their stored order, then built-ins and plugin
 * contributions nothing stored yet, visible. Keys that are unknown or not available now are skipped.
 */
function resolveSidebarListItems<
  Id extends string,
  Group extends { pluginId: string; contributionId: string },
>(input: {
  builtinIds: readonly Id[];
  pluginGroups: readonly Group[];
  preferences: readonly SidebarNavPreference[];
}): SidebarListItem<Id, Group>[] {
  const { builtinIds } = input;
  const groupsByKey = new Map(
    input.pluginGroups.map((group) => [pluginSidebarNavKey(group), group] as const),
  );
  const items: SidebarListItem<Id, Group>[] = [];
  const placed = new Set<string>();

  for (const preference of input.preferences) {
    if (placed.has(preference.key)) continue;
    const group = groupsByKey.get(preference.key);
    if (group) {
      placed.add(preference.key);
      items.push({ kind: "plugin", key: preference.key, group, visible: preference.visible });
    } else if (isBuiltinId(builtinIds, preference.key)) {
      placed.add(preference.key);
      items.push({
        kind: "builtin",
        key: preference.key,
        id: preference.key,
        visible: preference.visible,
      });
    }
  }

  for (const id of builtinIds) {
    if (placed.has(id)) continue;
    items.push({ kind: "builtin", key: id, id, visible: true });
  }
  for (const [key, group] of groupsByKey) {
    if (placed.has(key)) continue;
    items.push({ kind: "plugin", key, group, visible: true });
  }
  return items;
}

export function resolveSidebarNavItems<Section extends SidebarSection>(input: {
  section: Section;
  pluginGroups: readonly PluginSidebarGroup[];
  preferences: readonly SidebarNavPreference[];
}): SidebarNavItem<Section>[] {
  const builtinIds: readonly BuiltinSidebarItemId<Section>[] =
    BUILTIN_SIDEBAR_ITEM_IDS[input.section];
  return resolveSidebarListItems({
    builtinIds,
    pluginGroups: input.pluginGroups,
    preferences: input.preferences,
  });
}

export function resolveSidebarFooterIcons(input: {
  pluginGroups: readonly PluginSidebarFooterIconGroup[];
  preferences: readonly SidebarNavPreference[];
}): SidebarFooterIconItem[] {
  return resolveSidebarListItems({
    builtinIds: SIDEBAR_FOOTER_ICON_IDS,
    pluginGroups: input.pluginGroups,
    preferences: input.preferences,
  });
}

export interface CompactSidebarNav {
  /** Search is visible: it takes the row's free width. */
  search: boolean;
  /** The items drawn as icon buttons at the row's right, in list order. */
  icons: SidebarNavItem<"header">[];
  /** Plugin items with no icon of their own, kept as labelled rows under the row. */
  rows: SidebarNavItem<"header">[];
}

/** Splits the visible top-level items for the compact nav, keeping the user's order. */
export function splitCompactSidebarNav(
  visibleItems: readonly SidebarNavItem<"header">[],
): CompactSidebarNav {
  const nav: CompactSidebarNav = { search: false, icons: [], rows: [] };
  for (const item of visibleItems) {
    if (item.kind === "builtin" && item.id === "search") nav.search = true;
    else if (item.kind === "plugin" && item.group.kind === "item") nav.rows.push(item);
    else nav.icons.push(item);
  }
  return nav;
}

/**
 * Resolved items lead; entries for keys that are not currently available (a plugin that is
 * disconnected right now) follow so an unrelated edit does not erase them.
 */
function toPreferences(
  items: readonly SidebarNavPreference[],
  previous: readonly SidebarNavPreference[],
): SidebarNavPreference[] {
  const remaining = items.map(({ key, visible }) => ({ key, visible }));
  const availableKeys = new Set(remaining.map((preference) => preference.key));
  const preferences: SidebarNavPreference[] = [];
  const seenPrevious = new Set<string>();

  for (const preference of previous) {
    if (seenPrevious.has(preference.key)) continue;
    seenPrevious.add(preference.key);

    if (availableKeys.has(preference.key)) {
      const next = remaining.shift();
      if (next) preferences.push(next);
      continue;
    }

    preferences.push({ key: preference.key, visible: preference.visible });
  }

  preferences.push(...remaining);
  return preferences;
}

export function setSidebarNavItemVisible(input: {
  items: readonly SidebarNavPreference[];
  key: string;
  visible: boolean;
  previous: readonly SidebarNavPreference[];
}): SidebarNavPreference[] {
  const items = input.items.map(({ key, visible }) => ({
    key,
    visible: key === input.key ? input.visible : visible,
  }));
  return toPreferences(items, input.previous);
}

/**
 * Swaps the item with its neighbour among `among`, the keys it is ordered with where it is drawn.
 * Items outside `among` keep their positions, so a move is always visible where the item shows.
 */
export function moveSidebarNavItem(input: {
  items: readonly SidebarNavPreference[];
  /** The keys the item is ordered with where it is drawn. Every item's key when left out. */
  among?: readonly string[];
  key: string;
  direction: "up" | "down";
  previous: readonly SidebarNavPreference[];
}): SidebarNavPreference[] {
  const among = input.among ?? input.items.map((item) => item.key);
  const at = among.indexOf(input.key);
  const neighbourKey = at === -1 ? undefined : among[input.direction === "up" ? at - 1 : at + 1];
  const moved = input.items.find((item) => item.key === input.key);
  const neighbour = input.items.find((item) => item.key === neighbourKey);
  if (!moved || !neighbour) {
    return toPreferences(input.items, input.previous);
  }
  const items = input.items.map((item) => {
    if (item.key === moved.key) return neighbour;
    if (item.key === neighbour.key) return moved;
    return item;
  });
  return toPreferences(items, input.previous);
}
