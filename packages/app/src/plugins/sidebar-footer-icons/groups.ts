import type { RegisteredSidebarFooterIcon } from "../buttons/model";
import { pluginScreensHostKey } from "../contribution-host";
import { selectPluginHostTarget } from "../sidebar-groups";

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
