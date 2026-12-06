import type { RegisteredSidebarFooterIcon } from "./buttons/model";
import {
  getPreferredPluginContributionHost,
  legacySidebarItemHostKey,
  pluginScreensHostKey,
} from "./contribution-host";
import type {
  InstalledPlugin,
  PluginSidebarContribution,
  PluginSidebarItemContribution,
  PluginSidebarSection,
} from "./types";
import type { PluginIcon } from "@getpaseo/plugin/client";

export interface PluginSidebarTarget {
  plugin: InstalledPlugin;
  item: PluginSidebarItemContribution;
}

// COMPAT(pluginSidebarAliases): added in v0.11.0, remove after 2027-03-29
export interface PluginLegacySidebarTarget {
  plugin: InstalledPlugin;
  item: PluginSidebarContribution;
}

interface PluginSidebarGroupBase {
  key: string;
  pluginId: string;
  contributionId: string;
  title: string;
}

/**
 * One sidebar item, coalesced across every host that contributes it. A `legacy` group is an
 * `addSidebarItem` row: the app draws it with its registered icon and it opens its sidebar route.
 */
export type PluginSidebarGroup =
  | (PluginSidebarGroupBase & { kind: "item"; targets: PluginSidebarTarget[] })
  | (PluginSidebarGroupBase & {
      kind: "legacy";
      icon: PluginIcon;
      targets: PluginLegacySidebarTarget[];
    });

function groupKey(pluginId: string, section: PluginSidebarSection, itemId: string) {
  return section === "header"
    ? legacySidebarItemHostKey(pluginId, itemId)
    : `${pluginId}/sidebar-${section}/${itemId}`;
}

export function groupPluginSidebarItems(
  plugins: InstalledPlugin[],
  section: PluginSidebarSection,
): PluginSidebarGroup[] {
  const groups = new Map<string, PluginSidebarGroup>();
  for (const plugin of plugins) {
    const legacyItems = section === "header" ? plugin.legacySidebarItems : [];
    for (const item of legacyItems) {
      const key = groupKey(plugin.id, section, item.id);
      const existing = groups.get(key);
      if (existing?.kind === "legacy") existing.targets.push({ plugin, item });
      else if (!existing) {
        groups.set(key, {
          kind: "legacy",
          key,
          pluginId: plugin.id,
          contributionId: item.id,
          title: plugin.i18n.resolve(item.title, plugin.locale),
          icon: item.icon,
          targets: [{ plugin, item }],
        });
      }
    }
    for (const item of plugin.sidebarItems[section]) {
      const key = groupKey(plugin.id, section, item.id);
      const existing = groups.get(key);
      if (existing?.kind === "item") existing.targets.push({ plugin, item });
      else if (!existing) {
        groups.set(key, {
          kind: "item",
          key,
          pluginId: plugin.id,
          contributionId: item.id,
          title: plugin.i18n.resolve(item.title, plugin.locale),
          targets: [{ plugin, item }],
        });
      }
    }
  }
  return [...groups.values()];
}

/**
 * The host a group's row uses: the current route's host, else the remembered one, else the first.
 * A legacy row remembers its own host; other items share the host last used with the plugin's
 * screens.
 */
export function selectPluginSidebarTarget<Group extends PluginSidebarGroup>(
  group: Group,
  currentHostId: string | null,
): Group["targets"][number] {
  const targets: Group["targets"] = group.targets;
  return selectPluginHostTarget<Group["targets"][number]>({
    targets,
    serverIdOf: (target) => target.plugin.serverId,
    hostKey: group.kind === "legacy" ? group.key : pluginScreensHostKey(group.pluginId),
    currentHostId,
  });
}

/** A contribution's host: the current route's host, else the one remembered under `hostKey`, else the first. */
function selectPluginHostTarget<Target>(input: {
  targets: readonly Target[];
  serverIdOf: (target: Target) => string;
  hostKey: string;
  currentHostId: string | null;
}): Target {
  const { targets, serverIdOf, currentHostId } = input;
  const rememberedHostId = getPreferredPluginContributionHost(input.hostKey);
  return (
    targets.find((target) => serverIdOf(target) === currentHostId) ??
    targets.find((target) => serverIdOf(target) === rememberedHostId) ??
    targets[0]
  );
}

/** One plugin footer icon, coalesced across every host whose plugin registers it. */
export interface PluginSidebarFooterIconGroup {
  pluginId: string;
  contributionId: string;
  title: string;
  /** The icon's registration on each host, in registration order. */
  targets: RegisteredSidebarFooterIcon[];
}

export function groupPluginSidebarFooterIcons(
  entries: readonly RegisteredSidebarFooterIcon[],
): PluginSidebarFooterIconGroup[] {
  const groups = new Map<string, PluginSidebarFooterIconGroup>();
  for (const entry of entries) {
    const key = `${entry.installation.id}/${entry.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.targets.push(entry);
      continue;
    }
    groups.set(key, {
      pluginId: entry.installation.id,
      contributionId: entry.id,
      title: entry.button.title,
      targets: [entry],
    });
  }
  return [...groups.values()];
}

/**
 * The registration a group's icon draws, chosen like a plugin sidebar item's host: the current
 * route's host, else the host last used with the plugin's screens, else the first.
 */
export function selectPluginSidebarFooterIcon(
  group: PluginSidebarFooterIconGroup,
  currentHostId: string | null,
): RegisteredSidebarFooterIcon {
  return selectPluginHostTarget({
    targets: group.targets,
    serverIdOf: (entry) => entry.installation.serverId,
    hostKey: pluginScreensHostKey(group.pluginId),
    currentHostId,
  });
}
