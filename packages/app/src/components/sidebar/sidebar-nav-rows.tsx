import { router, usePathname } from "expo-router";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import Plus from "lucide-react-native/icons/plus";
import Search from "lucide-react-native/icons/search";
import SquarePen from "lucide-react-native/icons/square-pen";
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import {
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { density } from "@/styles/density";
import { resolveLayoutValue } from "@/components/ui/control-geometry";
import { useIsCompactFormFactor, WORKSPACE_SECONDARY_HEADER_HEIGHT } from "@/constants/layout";
import { SidebarHeaderRow } from "@/components/sidebar/sidebar-header-row";
import { useAppSettings } from "@/hooks/use-settings";
import { useShortcutKeys } from "@/keyboard";
import { PluginSidebarItem } from "@/plugins/sidebar-items";
import { canCreateWorktreeForProjectKind } from "@/projects/host-projects";
import { selectHostFeature } from "@/runtime/host-features";
import {
  builtinSidebarNavLabelKey,
  builtinSidebarNavShortcutAction,
  splitCompactSidebarNav,
  type BuiltinSidebarNavId,
  type SidebarNavItem,
} from "@/sidebar-nav/model";
import { useSidebarNavItems } from "@/sidebar-nav/use-sidebar-nav-items";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { selectWorkspace } from "@/stores/session-store-hooks/selectors";
import {
  buildNewAgentRoute,
  buildNewWorkspaceRoute,
  buildSchedulesRoute,
} from "@/utils/host-routes";

interface SidebarNavRowProps {
  onBeforeNavigate?: () => void;
  /** "icon" draws the item as an icon button in the compact nav row. */
  variant?: "compact" | "inline" | "icon";
}

interface SidebarNavRowsProps extends SidebarNavRowProps {
  /** Style for the group wrapper, which the sidebar owns. */
  style?: StyleProp<ViewStyle>;
  /** Sits to the right of the first row, which shrinks to make room. */
  firstRowTrailing?: ReactNode;
}

/** The top-level items the user keeps visible, in display order. */
export function useVisibleSidebarNavItems() {
  const { items } = useSidebarNavItems("header");
  return useMemo(() => items.filter((item) => item.visible), [items]);
}

/**
 * Top-level sidebar navigation, ordered and filtered by the user's
 * `sidebarNavItems` preference. Renders nothing — not even the bordered group
 * wrapper — when every item is hidden and there is no `firstRowTrailing`.
 */
export function SidebarNavRows({ style, onBeforeNavigate, firstRowTrailing }: SidebarNavRowsProps) {
  const visibleItems = useVisibleSidebarNavItems();
  const {
    settings: { sidebarNavCompact },
  } = useAppSettings();
  const isCompactFormFactor = useIsCompactFormFactor();
  // A 1px line renders as whole device pixels (Chromium floors border widths), so at a zoomed
  // scale such as 1.83 it is one device pixel thick. The window's scale includes the zoom level.
  const { scale } = useWindowDimensions();
  const hairline = Math.max(1, Math.floor(scale)) / scale;
  const groupRef = useRef<View | null>(null);

  if (visibleItems.length === 0 && !firstRowTrailing) return null;

  function renderItem(item: SidebarNavItem<"header">, variant: SidebarNavRowProps["variant"]) {
    if (item.kind === "plugin") {
      return (
        <PluginSidebarItem
          key={item.key}
          group={item.group}
          section="header"
          fallbackAnchorRef={groupRef}
          onBeforeNavigate={onBeforeNavigate}
          variant={variant === "icon" ? "icon" : "compact"}
        />
      );
    }
    const Row = BUILTIN_ROWS[item.id];
    return <Row key={item.key} onBeforeNavigate={onBeforeNavigate} variant={variant} />;
  }

  if (sidebarNavCompact) {
    const nav = splitCompactSidebarNav(visibleItems);
    return (
      <View ref={groupRef} collapsable={false} style={style}>
        <View
          style={[styles.firstRow, !isCompactFormFactor && styles.compactFirstRowOnRail(hairline)]}
        >
          <View style={styles.compactRow}>
            {nav.search ? <CompactSearchSlot /> : <View style={styles.compactSpacer} />}
            {nav.icons.map((item) => renderItem(item, "icon"))}
          </View>
          {firstRowTrailing}
        </View>
        {nav.rows.map((item) => renderItem(item, "compact"))}
      </View>
    );
  }

  const [firstRow, ...restRows] = visibleItems.map((item) => renderItem(item, "compact"));

  return (
    <View ref={groupRef} collapsable={false} style={style}>
      {firstRowTrailing ? (
        <View style={styles.firstRow}>
          <View style={styles.firstRowItem}>{firstRow}</View>
          {firstRowTrailing}
        </View>
      ) : (
        firstRow
      )}
      {restRows}
    </View>
  );
}

/** Below this width the compact row's Search drops its label and shows its icon alone. */
const SEARCH_LABEL_MIN_WIDTH = 96;

/**
 * Search in the compact nav row: it takes the row's free width, and gives up its label first when
 * the icons leave too little of it. Icons that still don't fit wrap onto a second line.
 */
function CompactSearchSlot() {
  const [width, setWidth] = useState<number | null>(null);
  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  }, []);
  const showsLabel = width === null || width >= SEARCH_LABEL_MIN_WIDTH;
  return (
    <View style={styles.compactSearch} onLayout={handleLayout}>
      <SidebarSearchRow variant={showsLabel ? "inline" : "icon"} />
    </View>
  );
}

export function resolveOpenNewWorkspaceRoute(
  sessionState: ReturnType<typeof useSessionStore.getState>,
  serverId: string | null,
  workspaceId: string | null,
) {
  if (!serverId) {
    return buildNewWorkspaceRoute();
  }

  const activeWorkspace = selectWorkspace(sessionState, serverId, workspaceId);
  // The next workspace starts where the active one is: with no project when it has none.
  if (activeWorkspace?.projectId === null) {
    const noProject = selectHostFeature(sessionState, serverId, "projectlessWorkspaces");
    return buildNewWorkspaceRoute({ serverId, noProject });
  }
  if (!activeWorkspace?.projectId || !activeWorkspace.projectRootPath) {
    return buildNewWorkspaceRoute({ serverId });
  }
  const supportsWorkspaceMultiplicity = selectHostFeature(
    sessionState,
    serverId,
    "workspaceMultiplicity",
  );
  if (
    !supportsWorkspaceMultiplicity &&
    !canCreateWorktreeForProjectKind(activeWorkspace.projectKind)
  ) {
    return buildNewWorkspaceRoute({ serverId });
  }
  return buildNewWorkspaceRoute({
    serverId,
    sourceDirectory: activeWorkspace.projectRootPath,
    projectId: activeWorkspace.projectId,
  });
}

/**
 * Opens New workspace in the active workspace's project when its host can make another one, or
 * with no project when the active workspace has none.
 */
export function useOpenNewWorkspace(onBeforeNavigate?: () => void): () => void {
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  const activeWorkspaceServerId = activeWorkspaceSelection?.serverId ?? null;
  const activeWorkspaceId = activeWorkspaceSelection?.workspaceId ?? null;

  return useCallback(() => {
    onBeforeNavigate?.();
    router.navigate(
      resolveOpenNewWorkspaceRoute(
        useSessionStore.getState(),
        activeWorkspaceServerId,
        activeWorkspaceId,
      ),
    );
  }, [activeWorkspaceId, activeWorkspaceServerId, onBeforeNavigate]);
}

const SidebarNewWorkspaceRow = memo(function SidebarNewWorkspaceRow({
  onBeforeNavigate,
  variant = "compact",
}: SidebarNavRowProps) {
  const { t } = useTranslation();
  const shortcutKeys = useShortcutKeys(builtinSidebarNavShortcutAction("new-workspace"));
  const handlePress = useOpenNewWorkspace(onBeforeNavigate);

  return (
    <SidebarHeaderRow
      icon={Plus}
      label={t(builtinSidebarNavLabelKey("new-workspace"))}
      onPress={handlePress}
      testID="sidebar-global-new-workspace"
      variant={variant}
      shortcutKeys={shortcutKeys}
    />
  );
});

function SidebarNewAgentRow({ onBeforeNavigate, variant = "compact" }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    router.push(buildNewAgentRoute());
  }, [onBeforeNavigate]);

  return (
    <SidebarHeaderRow
      icon={SquarePen}
      label={t(builtinSidebarNavLabelKey("new-agent"))}
      onPress={handlePress}
      isActive={pathname === buildNewAgentRoute()}
      testID="sidebar-new-agent"
      variant={variant}
    />
  );
}

function SidebarSearchRow({ variant = "compact" }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const shortcutKeys = useShortcutKeys(builtinSidebarNavShortcutAction("search"));
  const setCommandCenterOpen = useKeyboardShortcutsStore((state) => state.setCommandCenterOpen);
  const handlePress = useCallback(() => {
    setCommandCenterOpen(true);
  }, [setCommandCenterOpen]);

  return (
    <SidebarHeaderRow
      icon={Search}
      label={t(builtinSidebarNavLabelKey("search"))}
      onPress={handlePress}
      testID="sidebar-search"
      variant={variant}
      shortcutKeys={shortcutKeys}
    />
  );
}

function SidebarSchedulesRow({ onBeforeNavigate, variant = "compact" }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    router.push(buildSchedulesRoute());
  }, [onBeforeNavigate]);

  return (
    <SidebarHeaderRow
      icon={CalendarClock}
      label={t(builtinSidebarNavLabelKey("schedules"))}
      onPress={handlePress}
      isActive={pathname.includes("/schedules")}
      testID="sidebar-schedules"
      variant={variant}
    />
  );
}

const BUILTIN_ROWS: Record<BuiltinSidebarNavId, ComponentType<SidebarNavRowProps>> = {
  "new-workspace": SidebarNewWorkspaceRow,
  "new-agent": SidebarNewAgentRow,
  search: SidebarSearchRow,
  schedules: SidebarSchedulesRow,
};

const styles = StyleSheet.create((theme) => ({
  firstRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  // On desktop the compact row lines up with the workspace tab rail beside it. Whatever follows
  // the row starts 6px below it: the nav block's bottom padding when it is the only row, or the
  // 2px row gap plus a plugin SidebarSeparator's 4px margin. The rail draws its line inside its
  // own height, so the row stops one line short of it, and the next line lands on the rail's.
  // A minimum, not a fixed height: icons that wrap onto a second line in a narrow sidebar, or
  // touch-sized buttons taller than the row, grow it instead of being clipped.
  compactFirstRowOnRail: (hairline: number) => ({
    minHeight:
      resolveLayoutValue(WORKSPACE_SECONDARY_HEADER_HEIGHT, { compactLayout: false }) -
      theme.spacing[1.5] -
      hairline,
  }),
  firstRowItem: {
    flex: 1,
    minWidth: 0,
  },
  // Inset like the labelled rows, so Search's icon stays on their rail. Icons sit edge to edge, as
  // in the footer's icon line, and wrap to the right when the row is too narrow for them.
  compactRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: theme.spacing[2],
  },
  compactSearch: {
    flexGrow: 1,
    flexBasis: density.iconButton,
    minWidth: density.iconButton,
    marginRight: theme.spacing[1],
  },
  compactSpacer: {
    flexGrow: 1,
  },
}));
