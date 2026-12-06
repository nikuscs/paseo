import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useAppSettings } from "@/hooks/use-settings";
import type { AppSettings } from "@/hooks/use-settings/storage";
import { useInstalledPlugins } from "@/plugins/registry";
import { pluginSidebarFooterIconStore } from "@/plugins/buttons";
import { groupPluginSidebarFooterIcons, groupPluginSidebarItems } from "@/plugins/sidebar-groups";
import {
  moveSidebarNavItem,
  PINNED_SIDEBAR_FOOTER_ICON_ID,
  resolveSidebarFooterIcons,
  resolveSidebarNavItems,
  setSidebarNavItemVisible,
  type SidebarFooterIconItem,
  type SidebarNavItem,
  type SidebarNavPreference,
  type SidebarSection,
} from "./model";

const PREFERENCE_FIELDS = {
  header: "sidebarNavItems",
  footer: "sidebarFooterItems",
} as const satisfies Record<SidebarSection, keyof AppSettings>;

type SidebarListField = (typeof PREFERENCE_FIELDS)[SidebarSection] | "sidebarFooterIcons";

interface SidebarList<Item extends SidebarNavPreference> {
  /** Every item in display order, hidden ones included. */
  items: Item[];
  setVisible: (key: string, visible: boolean) => void;
  move: (key: string, direction: "up" | "down") => void;
}

/**
 * One user-ordered sidebar list stored under `field`. Edits resolve against the stored value at
 * write time, so two quick edits never overwrite each other. `isMovable` leaves pinned items out
 * of reordering: a move steps over them as if they were not there.
 */
function useSidebarList<Item extends SidebarNavPreference>(
  field: SidebarListField,
  resolve: (preferences: readonly SidebarNavPreference[]) => Item[],
  isMovable?: (item: Item) => boolean,
): SidebarList<Item> {
  const { settings, updateSettings } = useAppSettings();
  const preferences = settings[field];
  const items = useMemo(() => resolve(preferences), [preferences, resolve]);

  const setVisible = useCallback(
    (key: string, visible: boolean) => {
      void updateSettings((current) => {
        const previous = current[field];
        return {
          [field]: setSidebarNavItemVisible({ items: resolve(previous), key, visible, previous }),
        };
      });
    },
    [field, resolve, updateSettings],
  );

  const move = useCallback(
    (key: string, direction: "up" | "down") => {
      void updateSettings((current) => {
        const previous = current[field];
        const resolved = resolve(previous);
        const movable = isMovable ? resolved.filter(isMovable) : resolved;
        return {
          [field]: moveSidebarNavItem({ items: movable, key, direction, previous }),
        };
      });
    },
    [field, isMovable, resolve, updateSettings],
  );

  return { items, setVisible, move };
}

export interface UseSidebarNavItemsReturn<Section extends SidebarSection> {
  /** Every item in the section in display order, hidden ones included. */
  items: SidebarNavItem<Section>[];
  setVisible: (key: string, visible: boolean) => void;
  move: (key: string, direction: "up" | "down") => void;
}

export function useSidebarNavItems<Section extends SidebarSection>(
  section: Section,
): UseSidebarNavItemsReturn<Section> {
  const plugins = useInstalledPlugins();
  const pluginGroups = useMemo(() => groupPluginSidebarItems(plugins, section), [plugins, section]);
  const resolve = useCallback(
    (preferences: readonly SidebarNavPreference[]) =>
      resolveSidebarNavItems({ section, pluginGroups, preferences }),
    [pluginGroups, section],
  );
  return useSidebarList(PREFERENCE_FIELDS[section], resolve);
}

function isMovableFooterIcon(item: SidebarFooterIconItem): boolean {
  return item.key !== PINNED_SIDEBAR_FOOTER_ICON_ID;
}

export interface UseSidebarFooterIconsReturn {
  /** The reorderable icons in display order, hidden ones included. */
  items: SidebarFooterIconItem[];
  /** Help and support: shown at the row's right end beside Settings, hideable but not movable. */
  pinned: SidebarFooterIconItem[];
  setVisible: (key: string, visible: boolean) => void;
  move: (key: string, direction: "up" | "down") => void;
}

/** The footer's bottom row of icons. Settings ends the row and is not part of the list. */
export function useSidebarFooterIcons(): UseSidebarFooterIconsReturn {
  const footerIconEntries = useSyncExternalStore(
    pluginSidebarFooterIconStore.subscribe,
    pluginSidebarFooterIconStore.getSnapshot,
    pluginSidebarFooterIconStore.getSnapshot,
  );
  const pluginGroups = useMemo(
    () => groupPluginSidebarFooterIcons(footerIconEntries),
    [footerIconEntries],
  );
  const resolve = useCallback(
    (preferences: readonly SidebarNavPreference[]) =>
      resolveSidebarFooterIcons({ pluginGroups, preferences }),
    [pluginGroups],
  );
  const { items, setVisible, move } = useSidebarList(
    "sidebarFooterIcons",
    resolve,
    isMovableFooterIcon,
  );
  const movable = useMemo(() => items.filter(isMovableFooterIcon), [items]);
  const pinned = useMemo(() => items.filter((item) => !isMovableFooterIcon(item)), [items]);
  return { items: movable, pinned, setVisible, move };
}
