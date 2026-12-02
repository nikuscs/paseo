import { useMemo, useSyncExternalStore } from "react";
import { pluginSidebarFooterIconStore } from "../buttons";
import { groupPluginSidebarFooterIcons, type PluginSidebarFooterIconGroup } from "./groups";

export { selectPluginSidebarFooterIcon, type PluginSidebarFooterIconGroup } from "./groups";

/** Every plugin footer icon registered on any host, one group per plugin and icon id. */
export function usePluginSidebarFooterIconGroups(): PluginSidebarFooterIconGroup[] {
  const entries = useSyncExternalStore(
    pluginSidebarFooterIconStore.subscribe,
    pluginSidebarFooterIconStore.getSnapshot,
    pluginSidebarFooterIconStore.getSnapshot,
  );
  return useMemo(() => groupPluginSidebarFooterIcons(entries), [entries]);
}
