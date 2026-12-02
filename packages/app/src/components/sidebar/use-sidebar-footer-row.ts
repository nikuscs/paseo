import { usePathname } from "expo-router";
import { useMemo } from "react";
import { resolveSidebarFooterRow, type SidebarFooterRow } from "@/components/sidebar-footer-layout";
import type { RegisteredSidebarFooterIcon } from "@/plugins/buttons";
import { hostIdFromPathname } from "@/plugins/routes";
import {
  selectPluginSidebarFooterIcon,
  type PluginSidebarFooterIconGroup,
} from "@/plugins/sidebar-footer-icons";
import { useSidebarFooterIcons } from "@/sidebar-nav/use-sidebar-nav-items";

/**
 * The footer's bottom row in the user's Settings > Sidebar order. A plugin icon registered on
 * several hosts draws the current route's host's registration, like a plugin sidebar item.
 */
export function useSidebarFooterRow(): SidebarFooterRow<RegisteredSidebarFooterIcon> {
  const { items, pinned } = useSidebarFooterIcons();
  const currentHostId = hostIdFromPathname(usePathname());
  return useMemo(
    () =>
      resolveSidebarFooterRow({
        items: [...items, ...pinned],
        selectPluginIcon: (group: PluginSidebarFooterIconGroup) =>
          selectPluginSidebarFooterIcon(group, currentHostId),
      }),
    [currentHostId, items, pinned],
  );
}
