import { useWorkspaceRowPress } from "../../../modules/paseo-press-feedback";
import { PressHighlight as Pressable } from "@/components/ui/press-highlight";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { View, Text, ScrollView } from "react-native";
import { NestableScrollContainer } from "react-native-draggable-flatlist";
import type { GestureType } from "react-native-gesture-handler";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { type SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import type { StatusGroupKey } from "@/hooks/sidebar-status-view-model";
import {
  canSwipeToSettle,
  isSidebarWorkspaceGroupCollapsed,
  type SidebarWorkspaceGroup,
} from "@/components/sidebar/sidebar-labels";
import {
  SwipeToSettle,
  useIsSwipingRow,
  useSwipeDefersPressDown,
} from "@/components/sidebar/swipe-to-settle";
import { statusRowVisibilityPolicy } from "@/components/sidebar/sidebar-group-visibility";
import { useArchiveWorkspaceAgents } from "@/workspace/archive-workspace-agents";
import { SidebarFilterEmptyState } from "@/components/sidebar/empty-states";
import type { HostBadgeModel } from "@/hosts/appearance";
import { isWeb as platformIsWeb, isNative as platformIsNative } from "@/constants/platform";
import { useIsCompactFormFactor } from "@/constants/layout";
import { showsSidebarServiceStatus } from "@/constants/presentation";
import { useRevealsWithoutHover } from "@/hooks/hover-reveal";
import { StyleSheet } from "react-native-unistyles";
import { SeparatorFade } from "@/components/separator-fade";
import { hiddenSeparatorStyles, useSeparatorLines } from "@/components/separator-lines";
import { density, densityIconBox, densityIconProps } from "@/styles/density";
import type { SidebarSurfaceBackdrop } from "@/styles/surface-backdrop";
import { withUnistyles } from "react-native-unistyles";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleCheck from "lucide-react-native/icons/circle-check";
import CircleDot from "lucide-react-native/icons/circle-dot";
import CircleX from "lucide-react-native/icons/circle-x";
import Hourglass from "lucide-react-native/icons/hourglass";
import { useToast } from "@/contexts/toast-context";
import { SidebarToastClearance } from "@/components/sidebar/sidebar-toast-region";
import { useSidebarWorkspaceRename } from "@/workspace-rename";
import { useWorkspaceClipboardActions } from "@/hooks/use-workspace-clipboard-actions";
import { redirectIfArchivingActiveWorkspace } from "@/utils/sidebar-workspace-archive-redirect";
import { useWorkspaceArchive } from "@/workspace/use-workspace-archive";
import type { ShortcutKey } from "@/utils/format-shortcut";
import { useShortcutKeys } from "@/keyboard";
import { useWorkspaceReadState } from "@/hooks/use-workspace-read-state";
import {
  SidebarWorkspaceRowFrame,
  SidebarWorkspaceRowContent,
  resolveTrailingActionVisibility,
  type SidebarWorkspaceTrailingPresentation,
  SidebarWorkspaceTrailingActionBase,
  SidebarWorkspaceTrailingActionOverlay,
  SidebarWorkspaceTrailingActionSlot,
  sidebarWorkspaceRowStyles,
} from "@/components/sidebar/sidebar-workspace-row-content";
import { useOpenKebabMenuVisibility } from "@/components/sidebar/use-open-kebab-menu-visibility";
import { getSidebarRowBackdrop } from "@/components/sidebar/sidebar-row-backdrop";
import { getStatusDotColor } from "@/utils/status-dot-color";
import { selectWorkspaceServiceSummary } from "@/components/sidebar/workspace-meta-row";
import {
  SidebarWorkspaceTrailingContent,
  useSidebarWorkspaceTrailing,
  type SidebarWorkspaceTrailing,
} from "@/components/sidebar/workspace-trailing";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";
import {
  SidebarWorkspaceContextMenu,
  SidebarWorkspaceMenu,
} from "@/components/sidebar/sidebar-workspace-menu";
import { SidebarSectionHeader } from "@/components/sidebar/sidebar-section-header";
import { useSidebarRowDensity } from "@/components/sidebar/display-preferences/model";
import type { SidebarRowDensity } from "@/components/sidebar/display-preferences/row-density";
import { SidebarDividedRow } from "@/components/sidebar/sidebar-row-divider";
import { sidebarRowMetrics } from "@/components/sidebar/sidebar-row-metrics";
import { SidebarGroupToggleRow } from "@/components/sidebar/sidebar-group-toggle-row";
import {
  arrangeInboxItems,
  buildInboxListItems,
  inboxListItemKey,
  resolveInboxDrop,
  type InboxListItem,
} from "@/components/sidebar/inbox-pin-drop";
import { selectSidebarGroupVisibility } from "@/components/sidebar/sidebar-group-visibility";
import { useLimitedSidebarGroup } from "@/components/sidebar/use-limited-sidebar-group";
import {
  registerSidebarVisibleWorkspaceKeysReader,
  useIsSidebarSelectionMode,
  useIsWorkspaceBulkSelected,
  useSidebarSelectionStore,
  useWorkspaceSelectionPress,
} from "@/sidebar-selection";
import type { ToggleSidebarWorkspacePin } from "@/hooks/use-sidebar-workspace-pin";
import { DraggableList, type DraggableRenderItemInfo } from "@/components/draggable-list";
import type { DraggableListDragHandleProps } from "@/components/draggable-list.types";
import {
  SIDEBAR_DRAG_HOLD_MS,
  useLongPressDragInteraction,
} from "@/components/sidebar/use-long-press-drag-interaction";

// Themed icon wrappers
const mutedGroupIconProps = densityIconProps("sm", (theme) => ({
  color: theme.colors.foregroundMuted,
}));
// One mapping per bucket, resolved through the status-dot producer so a group header and
// the rows under it cannot disagree about what "failed" looks like.
const needsInputGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "needs_input" }) ?? undefined,
}));
const failedGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "failed" }) ?? undefined,
}));
const attentionGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "attention" }) ?? undefined,
}));
const runningGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "running" }) ?? undefined,
}));

const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedChevronRight = withUnistyles(ChevronRight);
const ThemedCircleAlert = withUnistyles(CircleAlert);
const ThemedCircleCheck = withUnistyles(CircleCheck);
const ThemedCircleDot = withUnistyles(CircleDot);
const ThemedCircleX = withUnistyles(CircleX);
const ThemedHourglass = withUnistyles(Hourglass);
const EMPTY_SHORTCUT_INDEX = new Map<string, number>();

/**
 * Rows in a quiet group (inbox Settled) ask nothing of you, so they sit faded and gray until
 * hovered or opened. A context rather than a prop, because the row is five components deep.
 */
const QuietGroupRowsContext = createContext(false);

function statusWorkspaceKeyExtractor(workspace: SidebarWorkspaceEntry): string {
  return workspace.workspaceKey;
}

interface StatusWorkspaceListProps {
  groups: SidebarWorkspaceGroup[];
  pinnedWorkspaces: SidebarWorkspaceEntry[];
  projectIconByProjectViewKey: ReadonlyMap<string, string | null>;
  shortcutIndexByWorkspaceKey: Map<string, number>;
  showShortcutBadges: boolean;
  onWorkspacePress?: () => void;
  hostBadgeByServerId: ReadonlyMap<string, HostBadgeModel>;
  supportsPinningByServerId: ReadonlyMap<string, boolean>;
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
  onPinnedWorkspaceReorder: (workspaces: SidebarWorkspaceEntry[]) => void;
  listHeaderComponent?: ReactNode;
  /** Swaps the group list for the label filter's empty state. Never the header above it. */
  sidebarFilterEmpty?: boolean;
  parentGestureRef?: MutableRefObject<GestureType | undefined>;
  dragGestureHostActive?: boolean;
}

export function SidebarStatusWorkspaceList({
  groups,
  pinnedWorkspaces,
  projectIconByProjectViewKey,
  shortcutIndexByWorkspaceKey,
  showShortcutBadges,
  onWorkspacePress,
  hostBadgeByServerId,
  supportsPinningByServerId,
  onToggleWorkspacePin,
  onPinnedWorkspaceReorder,
  listHeaderComponent,
  sidebarFilterEmpty = false,
  parentGestureRef,
  dragGestureHostActive,
}: StatusWorkspaceListProps) {
  const { t } = useTranslation();
  const separatorLines = useSeparatorLines();
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  const collapsedWorkspaceGroupKeys = useSidebarCollapsedSectionsStore(
    (state) => state.collapsedWorkspaceGroupKeys,
  );
  const pinnedCollapsed = useSidebarCollapsedSectionsStore((state) => state.collapsedPinned);
  const togglePinnedCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.togglePinnedCollapsed,
  );
  const [pinnedWorkspacesExpanded, setPinnedWorkspacesExpanded] = useState(false);
  const togglePinnedWorkspacesExpanded = useCallback(
    () => setPinnedWorkspacesExpanded((current) => !current),
    [],
  );
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<ReadonlySet<string>>(() => new Set());
  const toggleGroupWorkspacesExpanded = useCallback((groupKey: string) => {
    setExpandedGroupKeys((current) => {
      const next = new Set(current);
      if (!next.delete(groupKey)) next.add(groupKey);
      return next;
    });
  }, []);
  const {
    leadingItem: leadingPinnedWorkspace,
    visibleItems: visiblePinnedWorkspaces,
    canToggle: canTogglePinnedWorkspaces,
  } = useLimitedSidebarGroup({
    items: pinnedWorkspaces,
    selection: activeWorkspaceSelection,
    expanded: pinnedWorkspacesExpanded,
  });

  const visibleOrderInputRef = useRef({
    pinnedCollapsed,
    leadingPinnedWorkspace,
    visiblePinnedWorkspaces,
    groups,
    collapsedWorkspaceGroupKeys,
    expandedGroupKeys,
    activeWorkspaceSelection,
  });
  visibleOrderInputRef.current = {
    pinnedCollapsed,
    leadingPinnedWorkspace,
    visiblePinnedWorkspaces,
    groups,
    collapsedWorkspaceGroupKeys,
    expandedGroupKeys,
    activeWorkspaceSelection,
  };

  useEffect(() => {
    return registerSidebarVisibleWorkspaceKeysReader(() => {
      const current = visibleOrderInputRef.current;
      const keys: string[] = [];
      if (!current.pinnedCollapsed) {
        if (current.leadingPinnedWorkspace) {
          keys.push(current.leadingPinnedWorkspace.workspaceKey);
        }
        for (const item of current.visiblePinnedWorkspaces) {
          keys.push(item.workspaceKey);
        }
      }
      for (const group of current.groups) {
        if (
          isSidebarWorkspaceGroupCollapsed(group, current.collapsedWorkspaceGroupKeys) ||
          group.rows.length === 0
        ) {
          continue;
        }
        const { visibleItems } = selectSidebarGroupVisibility({
          items: group.rows,
          selection: current.activeWorkspaceSelection,
          expanded: current.expandedGroupKeys.has(group.key),
          policy: groupVisibilityPolicy(group),
        });
        for (const item of visibleItems) {
          keys.push(item.workspaceKey);
        }
      }
      return keys;
    });
  }, []);

  const statusShortcutIndex = showShortcutBadges
    ? shortcutIndexByWorkspaceKey
    : EMPTY_SHORTCUT_INDEX;
  const renderPinnedWorkspaceRow = useCallback(
    (
      workspace: SidebarWorkspaceEntry,
      input?: {
        drag?: () => void;
        isDragging?: boolean;
        dragHandleProps?: DraggableListDragHandleProps;
      },
    ) => (
      <StatusWorkspaceRow
        key={workspace.workspaceKey}
        workspace={workspace}
        {...buildStatusRowProjectPresentation({
          workspace,
          projectIconByProjectViewKey,
          hostBadgeByServerId,
        })}
        inStatusGroup={false}
        shortcutNumber={statusShortcutIndex.get(workspace.workspaceKey) ?? null}
        showShortcutBadge={showShortcutBadges}
        canPin={supportsPinningByServerId.get(workspace.serverId) === true}
        onToggleWorkspacePin={onToggleWorkspacePin}
        onWorkspacePress={onWorkspacePress}
        drag={input?.drag}
        isDragging={input?.isDragging}
        dragHandleProps={input?.dragHandleProps}
      />
    ),
    [
      hostBadgeByServerId,
      onToggleWorkspacePin,
      onWorkspacePress,
      projectIconByProjectViewKey,
      showShortcutBadges,
      statusShortcutIndex,
      supportsPinningByServerId,
    ],
  );
  const hasLeadingPinnedWorkspace = leadingPinnedWorkspace !== null;
  const renderPinnedWorkspace = useCallback(
    ({
      item: workspace,
      index,
      drag,
      isActive,
      dragHandleProps,
    }: DraggableRenderItemInfo<SidebarWorkspaceEntry>) => (
      <SidebarDividedRow follows={!isActive && (index > 0 || hasLeadingPinnedWorkspace)}>
        {renderPinnedWorkspaceRow(workspace, {
          drag,
          isDragging: isActive,
          dragHandleProps,
        })}
      </SidebarDividedRow>
    ),
    [hasLeadingPinnedWorkspace, renderPinnedWorkspaceRow],
  );
  const pinDropGroup = sidebarFilterEmpty ? null : groups.find((group) => group.dragToPin);
  const content = pinDropGroup ? (
    <>
      <InboxPinnableList
        group={pinDropGroup}
        pinnedWorkspaces={pinnedWorkspaces}
        leadingPinnedWorkspace={leadingPinnedWorkspace}
        visiblePinnedWorkspaces={visiblePinnedWorkspaces}
        canTogglePinnedWorkspaces={canTogglePinnedWorkspaces}
        pinnedWorkspacesExpanded={pinnedWorkspacesExpanded}
        onTogglePinnedWorkspacesExpanded={togglePinnedWorkspacesExpanded}
        pinnedCollapsed={pinnedCollapsed}
        onTogglePinnedCollapsed={togglePinnedCollapsed}
        rowsExpanded={expandedGroupKeys.has(pinDropGroup.key)}
        onToggleRowsExpanded={toggleGroupWorkspacesExpanded}
        listHeaderComponent={listHeaderComponent}
        renderPinnedWorkspaceRow={renderPinnedWorkspaceRow}
        projectIconByProjectViewKey={projectIconByProjectViewKey}
        shortcutIndex={statusShortcutIndex}
        showShortcutBadges={showShortcutBadges}
        onWorkspacePress={onWorkspacePress}
        hostBadgeByServerId={hostBadgeByServerId}
        supportsPinningByServerId={supportsPinningByServerId}
        onToggleWorkspacePin={onToggleWorkspacePin}
        onPinnedWorkspaceReorder={onPinnedWorkspaceReorder}
        parentGestureRef={parentGestureRef}
        dragGestureHostActive={dragGestureHostActive}
      />
      <StatusGroupList
        groups={groups.filter((group) => group !== pinDropGroup)}
        collapsedWorkspaceGroupKeys={collapsedWorkspaceGroupKeys}
        expandedGroupKeys={expandedGroupKeys}
        onToggleGroupWorkspacesExpanded={toggleGroupWorkspacesExpanded}
        projectIconByProjectViewKey={projectIconByProjectViewKey}
        shortcutIndex={statusShortcutIndex}
        showShortcutBadges={showShortcutBadges}
        onWorkspacePress={onWorkspacePress}
        hostBadgeByServerId={hostBadgeByServerId}
        supportsPinningByServerId={supportsPinningByServerId}
        onToggleWorkspacePin={onToggleWorkspacePin}
      />
      <SidebarToastClearance />
    </>
  ) : (
    <>
      {pinnedWorkspaces.length > 0 ? (
        <View style={styles.pinnedSection} testID="sidebar-pinned-section">
          <SidebarSectionHeader
            title={t("sidebar.pinned.title")}
            collapsed={pinnedCollapsed}
            onToggle={togglePinnedCollapsed}
            testID="sidebar-pinned-section-header"
          />
          {pinnedCollapsed ? null : (
            <>
              {leadingPinnedWorkspace ? renderPinnedWorkspaceRow(leadingPinnedWorkspace) : null}
              <DraggableList
                testID="sidebar-pinned-list"
                data={visiblePinnedWorkspaces}
                keyExtractor={statusWorkspaceKeyExtractor}
                renderItem={renderPinnedWorkspace}
                onDragEnd={onPinnedWorkspaceReorder}
                scrollEnabled={false}
                useDragHandle
                dragHoldDelayMs={SIDEBAR_DRAG_HOLD_MS}
                nestable={platformIsNative}
                simultaneousGestureRef={parentGestureRef}
                gestureHostPresented={dragGestureHostActive}
              />
              {canTogglePinnedWorkspaces ? (
                <SidebarGroupToggleRow
                  expanded={pinnedWorkspacesExpanded}
                  onPress={togglePinnedWorkspacesExpanded}
                  testID="sidebar-pinned-show-more"
                />
              ) : null}
            </>
          )}
        </View>
      ) : null}
      {listHeaderComponent}
      {sidebarFilterEmpty ? (
        <SidebarFilterEmptyState />
      ) : (
        <StatusGroupList
          groups={groups}
          collapsedWorkspaceGroupKeys={collapsedWorkspaceGroupKeys}
          expandedGroupKeys={expandedGroupKeys}
          onToggleGroupWorkspacesExpanded={toggleGroupWorkspacesExpanded}
          projectIconByProjectViewKey={projectIconByProjectViewKey}
          shortcutIndex={statusShortcutIndex}
          showShortcutBadges={showShortcutBadges}
          onWorkspacePress={onWorkspacePress}
          hostBadgeByServerId={hostBadgeByServerId}
          supportsPinningByServerId={supportsPinningByServerId}
          onToggleWorkspacePin={onToggleWorkspacePin}
        />
      )}
      <SidebarToastClearance />
    </>
  );

  return (
    <SeparatorFade edges="both" style={styles.container}>
      {platformIsNative ? (
        <NestableScrollContainer
          style={styles.list}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          testID="sidebar-status-list-scroll"
        >
          {content}
        </NestableScrollContainer>
      ) : (
        <ScrollView
          style={[styles.list, !separatorLines && hiddenSeparatorStyles.fadeBoth]}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          testID="sidebar-status-list-scroll"
        >
          {content}
        </ScrollView>
      )}
    </SeparatorFade>
  );
}

function StatusGroupList({
  groups,
  collapsedWorkspaceGroupKeys,
  expandedGroupKeys,
  onToggleGroupWorkspacesExpanded,
  projectIconByProjectViewKey,
  shortcutIndex,
  showShortcutBadges,
  onWorkspacePress,
  hostBadgeByServerId,
  supportsPinningByServerId,
  onToggleWorkspacePin,
}: {
  groups: SidebarWorkspaceGroup[];
  collapsedWorkspaceGroupKeys: ReadonlySet<string>;
  expandedGroupKeys: ReadonlySet<string>;
  onToggleGroupWorkspacesExpanded: (groupKey: string) => void;
  projectIconByProjectViewKey: ReadonlyMap<string, string | null>;
  shortcutIndex: Map<string, number>;
  showShortcutBadges: boolean;
  onWorkspacePress?: () => void;
  hostBadgeByServerId: ReadonlyMap<string, HostBadgeModel>;
  supportsPinningByServerId: ReadonlyMap<string, boolean>;
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
}) {
  const topGroups = groups.filter((group) => !group.docked);
  const dockedGroups = groups.filter((group) => group.docked);
  const renderGroup = (group: SidebarWorkspaceGroup) => (
    <StatusGroupRows
      key={group.key}
      group={group}
      collapsed={isSidebarWorkspaceGroupCollapsed(group, collapsedWorkspaceGroupKeys)}
      workspacesExpanded={expandedGroupKeys.has(group.key)}
      onToggleWorkspacesExpanded={onToggleGroupWorkspacesExpanded}
      projectIconByProjectViewKey={projectIconByProjectViewKey}
      shortcutIndex={shortcutIndex}
      showShortcutBadges={showShortcutBadges}
      onWorkspacePress={onWorkspacePress}
      hostBadgeByServerId={hostBadgeByServerId}
      supportsPinningByServerId={supportsPinningByServerId}
      onToggleWorkspacePin={onToggleWorkspacePin}
    />
  );
  return (
    <>
      {topGroups.map(renderGroup)}
      {dockedGroups.length > 0 ? (
        <>
          {/* Grows to push the docked groups to the bottom while everything fits. */}
          <View style={styles.dockSpacer} />
          {dockedGroups.map(renderGroup)}
        </>
      ) : null}
    </>
  );
}

/**
 * Inbox's Pinned section and main list as one drag list, split by the Workspaces header, so a
 * row can be dragged across the header: up to pin it where it lands, down to unpin it. Rows
 * moved within the main list go back, because it follows the sort. See `inbox-pin-drop.ts`.
 */
function InboxPinnableList({
  group,
  pinnedWorkspaces,
  leadingPinnedWorkspace,
  visiblePinnedWorkspaces,
  canTogglePinnedWorkspaces,
  pinnedWorkspacesExpanded,
  onTogglePinnedWorkspacesExpanded,
  pinnedCollapsed,
  onTogglePinnedCollapsed,
  rowsExpanded,
  onToggleRowsExpanded,
  listHeaderComponent,
  renderPinnedWorkspaceRow,
  projectIconByProjectViewKey,
  shortcutIndex,
  showShortcutBadges,
  onWorkspacePress,
  hostBadgeByServerId,
  supportsPinningByServerId,
  onToggleWorkspacePin,
  onPinnedWorkspaceReorder,
  parentGestureRef,
  dragGestureHostActive,
}: {
  group: SidebarWorkspaceGroup;
  pinnedWorkspaces: SidebarWorkspaceEntry[];
  leadingPinnedWorkspace: SidebarWorkspaceEntry | null;
  visiblePinnedWorkspaces: SidebarWorkspaceEntry[];
  canTogglePinnedWorkspaces: boolean;
  pinnedWorkspacesExpanded: boolean;
  onTogglePinnedWorkspacesExpanded: () => void;
  pinnedCollapsed: boolean;
  onTogglePinnedCollapsed: () => void;
  rowsExpanded: boolean;
  onToggleRowsExpanded: (groupKey: string) => void;
  listHeaderComponent?: ReactNode;
  renderPinnedWorkspaceRow: (
    workspace: SidebarWorkspaceEntry,
    input?: {
      drag?: () => void;
      isDragging?: boolean;
      dragHandleProps?: DraggableListDragHandleProps;
    },
  ) => ReactNode;
  projectIconByProjectViewKey: ReadonlyMap<string, string | null>;
  shortcutIndex: Map<string, number>;
  showShortcutBadges: boolean;
  onWorkspacePress?: () => void;
  hostBadgeByServerId: ReadonlyMap<string, HostBadgeModel>;
  supportsPinningByServerId: ReadonlyMap<string, boolean>;
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
  onPinnedWorkspaceReorder: (workspaces: SidebarWorkspaceEntry[]) => void;
  parentGestureRef?: MutableRefObject<GestureType | undefined>;
  dragGestureHostActive?: boolean;
}) {
  const { t } = useTranslation();
  const rowDensity = useSidebarRowDensity();
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  const archiveWorkspaceAgents = useArchiveWorkspaceAgents();
  const { visibleItems: visibleRows, canToggle: canToggleRows } = useLimitedSidebarGroup({
    items: group.rows,
    selection: activeWorkspaceSelection,
    expanded: rowsExpanded,
    policy: groupVisibilityPolicy(group),
  });
  const toggleRowsExpanded = useCallback(
    () => onToggleRowsExpanded(group.key),
    [group.key, onToggleRowsExpanded],
  );
  const pinned = useMemo(
    () =>
      leadingPinnedWorkspace
        ? [leadingPinnedWorkspace, ...visiblePinnedWorkspaces]
        : visiblePinnedWorkspaces,
    [leadingPinnedWorkspace, visiblePinnedWorkspaces],
  );
  const items = useMemo(
    () =>
      buildInboxListItems({
        pinned,
        hasPinned: pinnedWorkspaces.length > 0,
        pinnedCollapsed,
        canTogglePinned: canTogglePinnedWorkspaces,
        rows: visibleRows,
        canToggleRows,
      }),
    [
      pinned,
      pinnedWorkspaces.length,
      pinnedCollapsed,
      canTogglePinnedWorkspaces,
      visibleRows,
      canToggleRows,
    ],
  );

  // A pin or unpin holds the dropped order until the host's answer moves the row for real.
  const [heldKeys, setHeldKeys] = useState<readonly string[] | null>(null);
  // A drop that changes nothing remounts the list, so it lets go of the order it was dropped in.
  const [resetCount, setResetCount] = useState(0);
  const held = heldKeys ? arrangeInboxItems(items, heldKeys) : null;
  if (heldKeys && !held) setHeldKeys(null);
  const data = held ?? items;

  const canPin = useCallback(
    (workspace: SidebarWorkspaceEntry) =>
      supportsPinningByServerId.get(workspace.serverId) === true,
    [supportsPinningByServerId],
  );
  const handleDragEnd = useCallback(
    (dropped: InboxListItem[], movedKey: string) => {
      const drop = resolveInboxDrop({ items: dropped, movedKey, canPin });
      switch (drop.kind) {
        case "none":
          setHeldKeys(null);
          setResetCount((count) => count + 1);
          return;
        case "reorderPinned":
          onPinnedWorkspaceReorder(drop.pinnedOrder);
          return;
        case "pin":
          setHeldKeys(dropped.map(inboxListItemKey));
          // The order lands first, so the pin shows up where the row was dropped.
          onPinnedWorkspaceReorder(drop.pinnedOrder);
          if (pinnedCollapsed) onTogglePinnedCollapsed();
          onToggleWorkspacePin(drop.workspace);
          return;
        case "unpin":
          setHeldKeys(dropped.map(inboxListItemKey));
          onToggleWorkspacePin(drop.workspace);
          return;
      }
    },
    [
      canPin,
      onPinnedWorkspaceReorder,
      onToggleWorkspacePin,
      onTogglePinnedCollapsed,
      pinnedCollapsed,
    ],
  );

  const renderItem = useCallback(
    ({ item, index, drag, isActive, dragHandleProps }: DraggableRenderItemInfo<InboxListItem>) => {
      const previous = index > 0 ? data[index - 1] : undefined;
      const follows = !isActive && previous?.kind === item.kind;
      switch (item.kind) {
        case "pinnedHeader":
          return (
            <SidebarSectionHeader
              title={t("sidebar.pinned.title")}
              collapsed={pinnedCollapsed}
              onToggle={onTogglePinnedCollapsed}
              testID="sidebar-pinned-section-header"
            />
          );
        case "pinned":
          return (
            <SidebarDividedRow follows={follows}>
              {renderPinnedWorkspaceRow(item.workspace, {
                drag,
                isDragging: isActive,
                dragHandleProps,
              })}
            </SidebarDividedRow>
          );
        case "pinnedToggle":
          return (
            <SidebarGroupToggleRow
              expanded={pinnedWorkspacesExpanded}
              onPress={onTogglePinnedWorkspacesExpanded}
              testID="sidebar-pinned-show-more"
            />
          );
        case "workspacesHeader":
          return (
            <View style={pinnedWorkspaces.length > 0 ? styles.pinnedSection : undefined}>
              {listHeaderComponent}
            </View>
          );
        case "row": {
          const draggable = canPin(item.workspace);
          return (
            <SidebarDividedRow follows={follows}>
              <SwipeToSettleRow
                workspace={item.workspace}
                archiveWorkspaceAgents={archiveWorkspaceAgents}
              >
                <StatusWorkspaceRow
                  workspace={item.workspace}
                  {...buildStatusRowProjectPresentation({
                    workspace: item.workspace,
                    projectIconByProjectViewKey,
                    hostBadgeByServerId,
                  })}
                  shortcutNumber={shortcutIndex.get(item.workspace.workspaceKey) ?? null}
                  showShortcutBadge={showShortcutBadges}
                  canPin={draggable}
                  onToggleWorkspacePin={onToggleWorkspacePin}
                  onWorkspacePress={onWorkspacePress}
                  inStatusGroup={false}
                  drag={draggable ? drag : undefined}
                  isDragging={isActive}
                  dragHandleProps={draggable ? dragHandleProps : undefined}
                />
              </SwipeToSettleRow>
            </SidebarDividedRow>
          );
        }
        case "rowsToggle":
          return (
            <SidebarGroupToggleRow
              expanded={rowsExpanded}
              onPress={toggleRowsExpanded}
              testID={`sidebar-status-group-show-more-${group.key}`}
            />
          );
      }
    },
    [
      archiveWorkspaceAgents,
      canPin,
      data,
      group.key,
      hostBadgeByServerId,
      listHeaderComponent,
      onTogglePinnedCollapsed,
      onTogglePinnedWorkspacesExpanded,
      onToggleWorkspacePin,
      onWorkspacePress,
      pinnedCollapsed,
      pinnedWorkspaces.length,
      pinnedWorkspacesExpanded,
      projectIconByProjectViewKey,
      renderPinnedWorkspaceRow,
      rowsExpanded,
      shortcutIndex,
      showShortcutBadges,
      t,
      toggleRowsExpanded,
    ],
  );

  return (
    <View style={styles.statusGroupBlockExpanded(rowDensity)}>
      <DraggableList
        key={resetCount}
        testID="sidebar-inbox-list"
        data={data}
        keyExtractor={inboxListItemKey}
        renderItem={renderItem}
        onDragEnd={handleDragEnd}
        extraData={activeWorkspaceSelection}
        scrollEnabled={false}
        useDragHandle
        dragHoldDelayMs={SIDEBAR_DRAG_HOLD_MS}
        nestable={platformIsNative}
        simultaneousGestureRef={parentGestureRef}
        gestureHostPresented={dragGestureHostActive}
      />
    </View>
  );
}

function groupVisibilityPolicy(group: SidebarWorkspaceGroup) {
  return statusRowVisibilityPolicy(group.capsUnreadAsDone === true);
}

function StatusGroupRows({
  group,
  collapsed,
  workspacesExpanded,
  onToggleWorkspacesExpanded,
  projectIconByProjectViewKey,
  shortcutIndex,
  showShortcutBadges,
  onWorkspacePress,
  hostBadgeByServerId,
  supportsPinningByServerId,
  onToggleWorkspacePin,
}: {
  group: SidebarWorkspaceGroup;
  collapsed: boolean;
  workspacesExpanded: boolean;
  onToggleWorkspacesExpanded: (groupKey: string) => void;
  projectIconByProjectViewKey: ReadonlyMap<string, string | null>;
  shortcutIndex: Map<string, number>;
  showShortcutBadges: boolean;
  onWorkspacePress?: () => void;
  hostBadgeByServerId: ReadonlyMap<string, HostBadgeModel>;
  supportsPinningByServerId: ReadonlyMap<string, boolean>;
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
}) {
  const rowDensity = useSidebarRowDensity();
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  const toggleWorkspacesExpanded = useCallback(
    () => onToggleWorkspacesExpanded(group.key),
    [group.key, onToggleWorkspacesExpanded],
  );
  // Workspace groups keep the open row in place, so there is never a leading row to draw.
  const { visibleItems: visibleWorkspaces, canToggle: canToggleWorkspaces } =
    useLimitedSidebarGroup({
      items: group.rows,
      selection: activeWorkspaceSelection,
      expanded: workspacesExpanded,
      policy: groupVisibilityPolicy(group),
    });
  // Rows indent from a status header's icon; under a bare or minimal header they sit flush.
  const indented = group.header.kind === "status";
  const archiveWorkspaceAgents = useArchiveWorkspaceAgents();

  function renderWorkspaceRow(workspace: SidebarWorkspaceEntry) {
    const row = renderStatusWorkspaceRow(workspace);
    if (!group.swipeToSettle) return row;
    return (
      <SwipeToSettleRow
        key={workspace.workspaceKey}
        workspace={workspace}
        archiveWorkspaceAgents={archiveWorkspaceAgents}
      >
        {row}
      </SwipeToSettleRow>
    );
  }

  function renderStatusWorkspaceRow(workspace: SidebarWorkspaceEntry) {
    return (
      <StatusWorkspaceRow
        key={workspace.workspaceKey}
        workspace={workspace}
        {...buildStatusRowProjectPresentation({
          workspace,
          projectIconByProjectViewKey,
          hostBadgeByServerId,
        })}
        shortcutNumber={shortcutIndex.get(workspace.workspaceKey) ?? null}
        showShortcutBadge={showShortcutBadges}
        canPin={supportsPinningByServerId.get(workspace.serverId) === true}
        onToggleWorkspacePin={onToggleWorkspacePin}
        onWorkspacePress={onWorkspacePress}
        inStatusGroup={indented}
      />
    );
  }

  return (
    <View style={collapsed ? undefined : styles.statusGroupBlockExpanded(rowDensity)}>
      <GroupHeader group={group} collapsed={collapsed} />
      {!collapsed ? (
        <QuietGroupRowsContext.Provider value={group.quiet === true}>
          <View
            style={styles.statusWorkspaceListContainer}
            testID={`sidebar-status-group-rows-${group.key}`}
          >
            {visibleWorkspaces.map((workspace, index) => (
              <SidebarDividedRow
                key={workspace.workspaceKey}
                follows={index > 0}
                indented={indented}
              >
                {renderWorkspaceRow(workspace)}
              </SidebarDividedRow>
            ))}
            {canToggleWorkspaces ? (
              <SidebarGroupToggleRow
                expanded={workspacesExpanded}
                onPress={toggleWorkspacesExpanded}
                indented={indented}
                testID={`sidebar-status-group-show-more-${group.key}`}
              />
            ) : null}
          </View>
        </QuietGroupRowsContext.Provider>
      ) : null}
    </View>
  );
}

function SwipeToSettleRow({
  workspace,
  archiveWorkspaceAgents,
  children,
}: {
  workspace: SidebarWorkspaceEntry;
  archiveWorkspaceAgents: ReturnType<typeof useArchiveWorkspaceAgents>;
  children: ReactNode;
}) {
  const { serverId, workspaceId } = workspace;
  const handleSettle = useCallback(
    () => archiveWorkspaceAgents({ serverId, workspaceId }),
    [archiveWorkspaceAgents, serverId, workspaceId],
  );
  return (
    <SwipeToSettle enabled={canSwipeToSettle(workspace)} onSettle={handleSettle}>
      {children}
    </SwipeToSettle>
  );
}

interface StatusRowProjectPresentation {
  hostBadge: HostBadgeModel | null;
  projectName: string;
  projectIconDataUri: string | null;
}

function buildStatusRowProjectPresentation({
  workspace,
  projectIconByProjectViewKey,
  hostBadgeByServerId,
}: {
  workspace: SidebarWorkspaceEntry;
  projectIconByProjectViewKey: ReadonlyMap<string, string | null>;
  hostBadgeByServerId: ReadonlyMap<string, HostBadgeModel>;
}): StatusRowProjectPresentation {
  return {
    hostBadge: hostBadgeByServerId.get(workspace.serverId) ?? null,
    projectName: workspace.projectName,
    projectIconDataUri: projectIconByProjectViewKey.get(workspace.projectViewKey) ?? null,
  };
}

function StatusGroupHeader({
  group,
  bucket,
  collapsed,
}: {
  group: SidebarWorkspaceGroup;
  bucket: StatusGroupKey;
  collapsed: boolean;
}) {
  const { t } = useTranslation();
  const [isHovered, setIsHovered] = useState(false);
  const rowDensity = useSidebarRowDensity();
  const toggleWorkspaceGroupCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.toggleWorkspaceGroupCollapsed,
  );
  const handlePress = useCallback(() => {
    toggleWorkspaceGroupCollapsed(group.key);
  }, [group.key, toggleWorkspaceGroupCollapsed]);
  const handleHoverIn = useCallback(() => setIsHovered(true), []);
  const handleHoverOut = useCallback(() => setIsHovered(false), []);
  const rowStyle = useMemo(
    () => [
      styles.statusGroupRow,
      styles.statusGroupRowDensity(rowDensity),
      isHovered && styles.statusGroupRowHovered,
    ],
    [rowDensity, isHovered],
  );
  const accessibilityState = useMemo(() => ({ expanded: !collapsed }), [collapsed]);

  return (
    <View onPointerEnter={handleHoverIn} onPointerLeave={handleHoverOut}>
      <Pressable
        accessibilityRole={platformIsWeb ? undefined : "button"}
        accessibilityLabel={t("sidebar.statusGroupAccessibility", { label: group.label })}
        accessibilityState={accessibilityState}
        style={rowStyle}
        highlightStyle={styles.statusGroupRowPressed}
        onPress={handlePress}
        testID={`sidebar-status-group-${group.key}`}
      >
        <View style={styles.statusGroupRowLeft}>
          <View style={styles.statusGroupLeadingVisualSlot}>
            <StatusGroupLeadingVisual
              bucket={bucket}
              collapsed={collapsed}
              showChevron={isHovered}
            />
          </View>
          <View style={styles.statusGroupTitleGroup}>
            <Text style={styles.statusGroupTitle} numberOfLines={1}>
              {group.label}
            </Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

function GroupHeader({ group, collapsed }: { group: SidebarWorkspaceGroup; collapsed: boolean }) {
  switch (group.header.kind) {
    case "none":
      return null;
    case "minimal":
      return <MinimalGroupHeader group={group} collapsed={collapsed} />;
    case "status":
      return <StatusGroupHeader group={group} bucket={group.header.bucket} collapsed={collapsed} />;
  }
}

/** A muted label, its count and a chevron, for groups that ask nothing of you. */
function MinimalGroupHeader({
  group,
  collapsed,
}: {
  group: SidebarWorkspaceGroup;
  collapsed: boolean;
}) {
  const { t } = useTranslation();
  const [isHovered, setIsHovered] = useState(false);
  const toggleWorkspaceGroupCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.toggleWorkspaceGroupCollapsed,
  );
  const handlePress = useCallback(() => {
    toggleWorkspaceGroupCollapsed(group.key);
  }, [group.key, toggleWorkspaceGroupCollapsed]);
  const handleHoverIn = useCallback(() => setIsHovered(true), []);
  const handleHoverOut = useCallback(() => setIsHovered(false), []);
  const rowStyle = useMemo(
    () => [styles.minimalGroupRow, isHovered && styles.statusGroupRowHovered],
    [isHovered],
  );
  const accessibilityState = useMemo(() => ({ expanded: !collapsed }), [collapsed]);

  return (
    <View onPointerEnter={handleHoverIn} onPointerLeave={handleHoverOut}>
      <Pressable
        accessibilityRole={platformIsWeb ? undefined : "button"}
        accessibilityLabel={t("sidebar.statusGroupAccessibility", { label: group.label })}
        accessibilityState={accessibilityState}
        style={rowStyle}
        highlightStyle={styles.statusGroupRowPressed}
        onPress={handlePress}
        testID={`sidebar-status-group-${group.key}`}
      >
        <Text style={styles.minimalGroupTitle} numberOfLines={1}>
          {group.label}
        </Text>
        <Text style={styles.minimalGroupCount}>{group.rows.length}</Text>
        {collapsed ? (
          <ThemedChevronRight uniProps={mutedGroupIconProps} />
        ) : (
          <ThemedChevronDown uniProps={mutedGroupIconProps} />
        )}
      </Pressable>
    </View>
  );
}

function StatusGroupLeadingVisual({
  bucket,
  collapsed,
  showChevron,
}: {
  bucket: StatusGroupKey;
  collapsed: boolean;
  showChevron: boolean;
}) {
  if (!showChevron) {
    return <StatusGroupIcon bucket={bucket} />;
  }
  if (collapsed) {
    return <ThemedChevronRight uniProps={mutedGroupIconProps} />;
  }
  return <ThemedChevronDown uniProps={mutedGroupIconProps} />;
}

function StatusGroupIcon({ bucket }: { bucket: StatusGroupKey }) {
  switch (bucket) {
    case "needs_input":
      return <ThemedCircleAlert uniProps={needsInputGroupIconProps} />;
    case "failed":
      return <ThemedCircleX uniProps={failedGroupIconProps} />;
    case "attention":
      return <ThemedCircleCheck uniProps={attentionGroupIconProps} />;
    case "running":
      return <ThemedCircleDot uniProps={runningGroupIconProps} />;
    // Muted like Done, because it is Done — the glass says only that it is still draining.
    case "recently_done":
      return <ThemedHourglass uniProps={mutedGroupIconProps} />;
    case "done":
      return <ThemedCircleCheck uniProps={mutedGroupIconProps} />;
  }
}

const StatusWorkspaceRow = memo(function StatusWorkspaceRow({
  workspace,
  hostBadge,
  projectName,
  projectIconDataUri,
  shortcutNumber,
  showShortcutBadge,
  canPin,
  onToggleWorkspacePin,
  reserveIdleStatusIndicatorSpace = true,
  inStatusGroup = true,
  drag,
  isDragging = false,
  dragHandleProps,
}: {
  workspace: SidebarWorkspaceEntry;
  hostBadge: HostBadgeModel | null;
  projectName: string;
  projectIconDataUri: string | null;
  shortcutNumber: number | null;
  showShortcutBadge: boolean;
  canPin: boolean;
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
  reserveIdleStatusIndicatorSpace?: boolean;
  /**
   * Whether the row sits under a status header, which is what it indents from. Pinned rows
   * are a flat list under their own header and sit flush.
   */
  inStatusGroup?: boolean;
  onWorkspacePress?: () => void;
  drag?: () => void;
  isDragging?: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}) {
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  const selected =
    activeWorkspaceSelection?.serverId === workspace.serverId &&
    activeWorkspaceSelection?.workspaceId === workspace.workspaceId;

  const isSwipingRow = useIsSwipingRow();
  const handlePress = useCallback(() => {
    if (!workspace.serverId || isSwipingRow()) return;
    navigateToWorkspace({ serverId: workspace.serverId, workspaceId: workspace.workspaceId });
  }, [isSwipingRow, workspace.serverId, workspace.workspaceId]);

  return (
    <StatusWorkspaceRowWithMenu
      workspace={workspace}
      hostBadge={hostBadge}
      projectName={projectName}
      projectIconDataUri={projectIconDataUri}
      selected={selected}
      shortcutNumber={shortcutNumber}
      showShortcutBadge={showShortcutBadge}
      canPin={canPin}
      onToggleWorkspacePin={onToggleWorkspacePin}
      reserveIdleStatusIndicatorSpace={reserveIdleStatusIndicatorSpace}
      inStatusGroup={inStatusGroup}
      onPress={handlePress}
      drag={drag}
      isDragging={isDragging}
      dragHandleProps={dragHandleProps}
    />
  );
});

function StatusWorkspaceRowWithMenu({
  workspace,
  hostBadge,
  projectName,
  projectIconDataUri,
  selected,
  shortcutNumber,
  showShortcutBadge,
  canPin,
  onToggleWorkspacePin,
  reserveIdleStatusIndicatorSpace = true,
  inStatusGroup = true,
  onPress,
  drag,
  isDragging = false,
  dragHandleProps,
}: {
  workspace: SidebarWorkspaceEntry;
  hostBadge: HostBadgeModel | null;
  projectName: string;
  projectIconDataUri: string | null;
  selected: boolean;
  shortcutNumber: number | null;
  showShortcutBadge: boolean;
  canPin: boolean;
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
  reserveIdleStatusIndicatorSpace?: boolean;
  /**
   * Whether the row sits under a status header, which is what it indents from. Pinned rows
   * are a flat list under their own header and sit flush.
   */
  inStatusGroup?: boolean;
  onPress: () => void;
  drag?: () => void;
  isDragging?: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [isHidingWorkspace, setIsHidingWorkspace] = useState(false);
  const rename = useSidebarWorkspaceRename(workspace);

  const redirectAfterArchive = useCallback(() => {
    redirectIfArchivingActiveWorkspace({
      serverId: workspace.serverId,
      workspaceId: workspace.workspaceId,
      activeWorkspaceSelection: selected
        ? { serverId: workspace.serverId, workspaceId: workspace.workspaceId }
        : null,
    });
  }, [selected, workspace]);

  const archiveController = useWorkspaceArchive({
    serverId: workspace.serverId,
    workspaceId: workspace.workspaceId,
    workspaceKind: workspace.workspaceKind,
    workspaceDirectory: workspace.workspaceDirectory,
    name: workspace.name,
    diffStat: workspace.diffStat,
    onArchiveStarted: redirectAfterArchive,
    onSetHiding: setIsHidingWorkspace,
  });
  const isArchiving =
    workspace.archivingAt !== null || isHidingWorkspace || archiveController.isConfirming;
  const showArchiveIndicator =
    workspace.archivingAt !== null || archiveController.isShowingArchiveIndicator;

  const handleArchive = useCallback(() => {
    if (isArchiving) return;
    archiveController.archive();
  }, [archiveController, isArchiving]);

  const handleSelectWorkspace = useCallback(() => {
    useSidebarSelectionStore.getState().enter(workspace.workspaceKey);
  }, [workspace.workspaceKey]);

  const clipboard = useWorkspaceClipboardActions();
  const handleCopyPath = useCallback(() => {
    clipboard.copyPath(workspace);
  }, [clipboard, workspace]);

  const handleCopyBranchName = useCallback(() => {
    clipboard.copyBranchName(workspace);
  }, [clipboard, workspace]);

  const isPinned = workspace.pinnedAt != null;
  const handleTogglePin = useCallback(() => {
    onToggleWorkspacePin(workspace);
  }, [onToggleWorkspacePin, workspace]);
  const onTogglePin = canPin ? handleTogglePin : undefined;

  const archiveShortcutKeys = useShortcutKeys("paseo/workspace.archive");
  const { hasClearableAttention, canMarkUnread, clearAttention, markUnread } =
    useWorkspaceReadState({
      serverId: workspace.serverId,
      workspaceId: workspace.workspaceId,
    });
  const handleMarkAsRead = useCallback(() => {
    void clearAttention().catch((error) => {
      toast.error(error instanceof Error ? error.message : "Failed to mark workspace as read");
    });
  }, [clearAttention, toast]);
  const handleMarkAsUnread = useCallback(() => {
    void markUnread().catch((error) => {
      toast.error(error instanceof Error ? error.message : "Failed to mark workspace as unread");
    });
  }, [markUnread, toast]);

  return (
    <>
      <StatusWorkspaceRowInner
        workspace={workspace}
        hostBadge={hostBadge}
        projectName={projectName}
        projectIconDataUri={projectIconDataUri}
        selected={selected}
        shortcutNumber={shortcutNumber}
        showShortcutBadge={showShortcutBadge}
        onPress={onPress}
        isArchiving={isArchiving}
        showArchiveIndicator={showArchiveIndicator}
        archiveLabel={t("sidebar.workspace.actions.archive")}
        archiveStatus={showArchiveIndicator ? "pending" : "idle"}
        archivePendingLabel={t("sidebar.workspace.actions.archiving")}
        onSelectWorkspace={handleSelectWorkspace}
        onArchive={handleArchive}
        onCopyBranchName={workspace.projectKind === "git" ? handleCopyBranchName : undefined}
        onCopyPath={handleCopyPath}
        onRename={rename.begin}
        titleEditor={rename.titleEditor}
        onMarkAsRead={hasClearableAttention ? handleMarkAsRead : undefined}
        onMarkAsUnread={canMarkUnread ? handleMarkAsUnread : undefined}
        archiveShortcutKeys={selected ? archiveShortcutKeys : null}
        isPinned={isPinned}
        onTogglePin={onTogglePin}
        reserveIdleStatusIndicatorSpace={reserveIdleStatusIndicatorSpace}
        inStatusGroup={inStatusGroup}
        drag={drag}
        isDragging={isDragging}
        dragHandleProps={dragHandleProps}
      />
      {rename.modal}
    </>
  );
}

interface StatusWorkspaceRowInnerProps {
  workspace: SidebarWorkspaceEntry;
  hostBadge: HostBadgeModel | null;
  projectName: string;
  projectIconDataUri: string | null;
  selected: boolean;
  shortcutNumber: number | null;
  showShortcutBadge: boolean;
  onPress: () => void;
  isArchiving: boolean;
  showArchiveIndicator: boolean;
  archiveLabel?: string;
  archiveStatus?: "idle" | "pending" | "success";
  archivePendingLabel?: string;
  onSelectWorkspace?: () => void;
  onArchive?: () => void;
  onCopyBranchName?: () => void;
  onCopyPath?: () => void;
  onRename?: () => void;
  /** Present while the row is renamed in place: the row stops pressing, dragging and hovering. */
  titleEditor?: ReactNode;
  onMarkAsRead?: () => void;
  onMarkAsUnread?: () => void;
  archiveShortcutKeys?: ShortcutKey[][] | null;
  isPinned?: boolean;
  onTogglePin?: () => void;
  reserveIdleStatusIndicatorSpace?: boolean;
  /** Pinned rows are flat under their own header; status-group rows indent from theirs. */
  inStatusGroup?: boolean;
  drag?: () => void;
  isDragging?: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}

function StatusWorkspaceRowInner(props: StatusWorkspaceRowInnerProps) {
  if (props.drag) {
    return <DraggableStatusWorkspaceRowInner {...props} drag={props.drag} />;
  }
  return <StatusWorkspaceRowInnerContent {...props} />;
}

function DraggableStatusWorkspaceRowInner(
  props: StatusWorkspaceRowInnerProps & { drag: () => void },
) {
  const dragInteraction = useLongPressDragInteraction({
    drag: props.drag,
    menuController: null,
  });
  return <StatusWorkspaceRowInnerContent {...props} dragInteraction={dragInteraction} />;
}

function StatusWorkspaceRowInnerContent({
  workspace,
  hostBadge,
  projectName,
  projectIconDataUri,
  selected,
  shortcutNumber,
  showShortcutBadge,
  onPress,
  isArchiving,
  showArchiveIndicator,
  archiveLabel,
  archiveStatus = "idle",
  archivePendingLabel,
  onSelectWorkspace,
  onArchive,
  onCopyBranchName,
  onCopyPath,
  onRename,
  titleEditor = null,
  onMarkAsRead,
  onMarkAsUnread,
  archiveShortcutKeys,
  isPinned,
  onTogglePin,
  reserveIdleStatusIndicatorSpace = true,
  inStatusGroup = true,
  isDragging = false,
  dragHandleProps,
  dragInteraction,
}: StatusWorkspaceRowInnerProps & {
  dragInteraction?: ReturnType<typeof useLongPressDragInteraction>;
}) {
  const isTouchPlatform = useRevealsWithoutHover();
  const inQuietGroup = useContext(QuietGroupRowsContext);
  // Service status is row metadata, not a hover control: it follows the layout, not the pointer.
  const isCompact = useIsCompactFormFactor();
  const showsServiceStatus = showsSidebarServiceStatus && !isCompact;
  const [isHighlighted, setIsHighlighted] = useState(false);
  const isSelectionMode = useIsSidebarSelectionMode();
  const isBulkSelected = useIsWorkspaceBulkSelected(workspace.workspaceKey);
  const trailing = useSidebarWorkspaceTrailing();
  const rowDensity = useSidebarRowDensity();
  const {
    role: _dragRole,
    tabIndex: _dragTabIndex,
    "aria-roledescription": _dragRoleDescription,
    ...dragAttributes
  } = dragHandleProps?.attributes ?? {};

  const serviceSummary = showsServiceStatus
    ? selectWorkspaceServiceSummary(workspace.scripts)
    : null;

  const rowSelected = isSelectionMode ? isBulkSelected : selected;
  const accessibilityState = useMemo(
    () => (isSelectionMode ? { checked: isBulkSelected } : { selected }),
    [isSelectionMode, isBulkSelected, selected],
  );
  const isEditingTitle = titleEditor !== null;
  const disableDrag = isEditingTitle || isSelectionMode;
  const didLongPressRef = dragInteraction?.didLongPressRef;
  const startDragPress = dragInteraction?.handlePressIn;
  const moveDragPress = dragInteraction?.handleTouchMove;
  const endDragPress = dragInteraction?.handlePressOut;
  const {
    onPress: handleNavigatePress,
    onPressIn: handleNavigatePressIn,
    delayPressIn,
    feedback,
  } = useWorkspaceRowPress({
    didLongPressRef,
    onPress,
    selected,
  });

  const defersPressDown = useSwipeDefersPressDown();
  const { onPress: handleRowPress, onPressIn: handleRowPressIn } = useWorkspaceSelectionPress({
    workspaceKey: workspace.workspaceKey,
    onNavigate: handleNavigatePress,
    onNavigatePressIn: defersPressDown ? undefined : handleNavigatePressIn,
    onPressIn: startDragPress,
  });

  return (
    <SidebarWorkspaceRowFrame
      workspace={workspace}
      isDragging={isDragging}
      isEditingTitle={isEditingTitle}
      isSelectionMode={isSelectionMode}
      showArchiveIndicator={showArchiveIndicator}
    >
      {({ isHovered, contextMenuOpen, onContextMenuOpenChange, hoverHandlers }) => {
        const showShortcut = showShortcutBadge && shortcutNumber !== null;
        const {
          trailingPresentation,
          showKebab: showKebabInSlot,
          showArchiveButton,
          showArchivingSpinner,
          showScrim,
          renderSlot,
          reserveSlotWidth,
          inlineActions,
        } = resolveTrailingActionVisibility({
          workspace,
          trailing,
          hasArchiveAction: Boolean(onArchive),
          isHovered,
          isTouchPlatform,
          showShortcut,
          isSelectionMode,
          showArchiveIndicator,
        });
        const workspaceRowStyle = getStatusWorkspaceRowStyle({
          selected: rowSelected,
          isHovered,
          inStatusGroup,
          isDragging,
          rowDensity,
          quiet: inQuietGroup,
        });
        const backdrop = getSidebarRowBackdrop({
          isDragging,
          isHighlighted,
          selected: rowSelected,
          isHovered,
        });
        return (
          <View
            {...dragAttributes}
            {...(disableDrag ? null : dragHandleProps?.listeners)}
            ref={dragHandleProps?.setActivatorNodeRef as unknown as Ref<View>}
            style={styles.workspaceRowContainer}
            {...hoverHandlers}
          >
            <SidebarWorkspaceContextMenu
              contextMenuOpen={contextMenuOpen}
              onContextMenuOpenChange={onContextMenuOpenChange}
              workspace={workspace}
              leadingProjectName={projectName}
              hostBadgeLabel={hostBadge?.label}
              serviceSummary={serviceSummary}
              workspaceKey={workspace.workspaceKey}
              onCopyPath={onCopyPath}
              onCopyBranchName={onCopyBranchName}
              onRename={onRename}
              onMarkAsRead={onMarkAsRead}
              onMarkAsUnread={onMarkAsUnread}
              onSelectWorkspace={onSelectWorkspace}
              onArchive={onArchive}
              archiveLabel={archiveLabel}
              archiveStatus={archiveStatus}
              archivePendingLabel={archivePendingLabel}
              archiveShortcutKeys={archiveShortcutKeys}
              isPinned={isPinned}
              onTogglePin={onTogglePin}
              openInFileManagerPath={workspace.workspaceDirectory}
              disabled={isArchiving}
              enabled={!isEditingTitle && !isSelectionMode}
              aria-selected={isSelectionMode ? undefined : selected}
              aria-checked={isSelectionMode ? isBulkSelected : undefined}
              accessibilityRole={isSelectionMode ? "checkbox" : "button"}
              accessibilityState={accessibilityState}
              style={workspaceRowStyle}
              highlightStyle={isEditingTitle ? undefined : styles.workspaceRowPressed}
              onHighlightChange={setIsHighlighted}
              delayPressIn={delayPressIn}
              onPressIn={isEditingTitle ? undefined : handleRowPressIn}
              onTouchMove={disableDrag ? undefined : moveDragPress}
              onPressOut={disableDrag ? undefined : endDragPress}
              onPress={isEditingTitle ? undefined : handleRowPress}
              testID={`sidebar-workspace-row-${workspace.workspaceKey}`}
            >
              <SidebarWorkspaceRowContent
                workspace={workspace}
                hostBadge={hostBadge}
                leadingProjectName={projectName}
                leadingProjectIconDataUri={projectIconDataUri}
                serviceSummary={serviceSummary}
                backdrop={backdrop}
                isHovered={isHovered}
                isLoading={false}
                showArchiveIndicator={showArchiveIndicator}
                isSelectionMode={isSelectionMode}
                isBulkSelected={isBulkSelected}
                shortcutNumber={shortcutNumber}
                showShortcutBadge={showShortcutBadge}
                reserveIdleStatusIndicatorSpace={reserveIdleStatusIndicatorSpace}
                titleEditor={titleEditor}
              >
                {renderSlot ? (
                  <StatusWorkspaceActionSlot
                    workspace={workspace}
                    backdrop={backdrop}
                    trailing={trailing}
                    trailingPresentation={trailingPresentation}
                    showKebab={showKebabInSlot}
                    showArchiveButton={showArchiveButton}
                    showArchivingSpinner={showArchivingSpinner}
                    showScrim={showScrim}
                    reserveSlotWidth={reserveSlotWidth}
                    inlineActions={inlineActions}
                    isPinned={isPinned}
                    onTogglePin={onTogglePin}
                    onCopyPath={onCopyPath}
                    onCopyBranchName={onCopyBranchName}
                    onRename={onRename}
                    onMarkAsRead={onMarkAsRead}
                    onMarkAsUnread={onMarkAsUnread}
                    onSelectWorkspace={onSelectWorkspace}
                    onArchive={onArchive}
                    archiveLabel={archiveLabel}
                    archiveStatus={archiveStatus}
                    archivePendingLabel={archivePendingLabel}
                    archiveShortcutKeys={archiveShortcutKeys}
                  />
                ) : null}
              </SidebarWorkspaceRowContent>
              {feedback}
            </SidebarWorkspaceContextMenu>
          </View>
        );
      }}
    </SidebarWorkspaceRowFrame>
  );
}

function StatusWorkspaceActionSlot({
  workspace,
  backdrop,
  trailing,
  trailingPresentation,
  showKebab,
  showArchiveButton,
  showArchivingSpinner,
  showScrim,
  reserveSlotWidth,
  inlineActions,
  isPinned,
  onTogglePin,
  onCopyPath,
  onCopyBranchName,
  onRename,
  onMarkAsRead,
  onMarkAsUnread,
  onSelectWorkspace,
  onArchive,
  archiveLabel,
  archiveStatus,
  archivePendingLabel,
  archiveShortcutKeys,
}: {
  workspace: SidebarWorkspaceEntry;
  backdrop: SidebarSurfaceBackdrop;
  trailing: SidebarWorkspaceTrailing;
  trailingPresentation: SidebarWorkspaceTrailingPresentation;
  showKebab: boolean;
  showArchiveButton: boolean;
  showArchivingSpinner: boolean;
  showScrim: boolean;
  reserveSlotWidth: boolean;
  inlineActions: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  onCopyPath?: () => void;
  onCopyBranchName?: () => void;
  onRename?: () => void;
  onMarkAsRead?: () => void;
  onMarkAsUnread?: () => void;
  onSelectWorkspace?: () => void;
  onArchive?: () => void;
  archiveLabel?: string;
  archiveStatus?: "idle" | "pending" | "success";
  archivePendingLabel?: string;
  archiveShortcutKeys?: ShortcutKey[][] | null;
}) {
  const kebab = useOpenKebabMenuVisibility(showKebab);
  return (
    <SidebarWorkspaceTrailingActionSlot reserveWidth={reserveSlotWidth} inline={inlineActions}>
      <SidebarWorkspaceTrailingActionBase presentation={trailingPresentation}>
        <SidebarWorkspaceTrailingContent
          workspace={workspace}
          trailing={trailing}
          backdrop={backdrop}
        />
      </SidebarWorkspaceTrailingActionBase>
      <SidebarWorkspaceTrailingActionOverlay
        visible={kebab.showKebab}
        scrimBackdrop={showScrim ? backdrop : undefined}
        workspaceKey={workspace.workspaceKey}
        onArchiveButtonPress={showArchiveButton ? onArchive : undefined}
        showArchiveIndicator={showArchivingSpinner}
        inline={inlineActions}
      >
        {kebab.showKebab && onArchive ? (
          <SidebarWorkspaceMenu
            {...kebab.menuProps}
            workspaceKey={workspace.workspaceKey}
            serverId={workspace.serverId}
            workspaceId={workspace.workspaceId}
            workspaceLabels={workspace.labels}
            onCopyPath={onCopyPath}
            onCopyBranchName={onCopyBranchName}
            onRename={onRename}
            onMarkAsRead={onMarkAsRead}
            onMarkAsUnread={onMarkAsUnread}
            onSelectWorkspace={onSelectWorkspace}
            onArchive={onArchive}
            archiveLabel={archiveLabel}
            archiveStatus={archiveStatus}
            archivePendingLabel={archivePendingLabel}
            archiveShortcutKeys={archiveShortcutKeys}
            isPinned={isPinned}
            onTogglePin={onTogglePin}
          />
        ) : null}
      </SidebarWorkspaceTrailingActionOverlay>
    </SidebarWorkspaceTrailingActionSlot>
  );
}

function getStatusWorkspaceRowStyle({
  selected,
  isHovered,
  inStatusGroup,
  isDragging,
  rowDensity,
  quiet,
}: {
  selected: boolean;
  isHovered: boolean;
  inStatusGroup: boolean;
  isDragging: boolean;
  rowDensity: SidebarRowDensity;
  /** Settled rows sit faded and gray until hovered or opened. */
  quiet: boolean;
}) {
  return [
    styles.workspaceRow,
    styles.workspaceRowDensity(rowDensity),
    inStatusGroup && sidebarWorkspaceRowStyles.rowIndented,
    isHovered && styles.workspaceRowHovered,
    selected && styles.sidebarRowSelected,
    isDragging && styles.workspaceRowDragging,
    quiet && !isHovered && !selected && styles.workspaceRowQuiet,
  ];
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    // Lets the dock spacer push docked groups to the bottom while everything fits.
    flexGrow: 1,
    paddingHorizontal: theme.spacing[2],
    // Keep status mode's Pinned/Workspaces boundary identical to project mode.
    paddingTop: 2,
    // Room for the sidebar toast comes from SidebarToastClearance at the end of the content.
    paddingBottom: theme.spacing[4],
  },
  pinnedSection: {
    marginBottom: theme.spacing[1],
  },
  // Matches `projectBlockExpanded` in sidebar-workspace-list.tsx. See the note there.
  statusGroupBlockExpanded: (rowDensity: SidebarRowDensity) => ({
    paddingBottom: sidebarRowMetrics(theme, rowDensity).groupGap,
  }),
  statusWorkspaceListContainer: {},
  dockSpacer: {
    flexGrow: 1,
    minHeight: theme.spacing[2],
  },
  minimalGroupRow: {
    minHeight: density.tightRowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    paddingVertical: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    marginBottom: theme.spacing[1],
    borderRadius: theme.borderRadius.lg,
    userSelect: "none",
  },
  minimalGroupTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    flexShrink: 1,
    minWidth: 0,
  },
  // The count sits at the trailing edge, just before the chevron.
  minimalGroupCount: {
    marginLeft: "auto",
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
  },
  statusGroupRow: {
    minHeight: density.rowHeight,
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing[2],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
    userSelect: "none",
  },
  statusGroupRowDensity: (rowDensity: SidebarRowDensity) =>
    sidebarRowMetrics(theme, rowDensity).row,
  statusGroupRowHovered: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
  statusGroupRowPressed: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
  },
  statusGroupRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flex: 1,
    minWidth: 0,
  },
  statusGroupLeadingVisualSlot: {
    position: "relative",
    width: densityIconBox("md"),
    height: densityIconBox("md"),
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  statusGroupTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    flex: 1,
    minWidth: 0,
  },
  statusGroupTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    fontWeight: "400",
    minWidth: 0,
    flexShrink: 1,
  },
  workspaceRowContainer: {
    position: "relative",
  },
  // Gray only where a filter is reliable; native rows fade.
  workspaceRowQuiet: {
    opacity: 0.6,
    _web: { filter: "grayscale(1)" },
  },
  workspaceRow: {
    minHeight: density.rowHeight,
    marginBottom: theme.spacing[0.5],
    paddingVertical: theme.spacing[2],
    paddingLeft: theme.spacing[2],
    paddingRight: theme.spacing[3],
    borderRadius: theme.borderRadius.lg,
    flexDirection: "column",
    alignItems: "stretch",
    justifyContent: "flex-start",
    gap: theme.spacing[1],
    userSelect: "none",
  },
  workspaceRowDensity: (rowDensity: SidebarRowDensity) =>
    sidebarRowMetrics(theme, rowDensity).stackedRow,
  workspaceRowHovered: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
  workspaceRowPressed: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
  },
  workspaceRowDragging: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
    borderWidth: 1,
    borderColor: theme.colors.border,
    // Web's SortableItem wrapper already applies scale(1.02); only scale here on native.
    ...(platformIsNative ? { transform: [{ scale: 1.02 }] } : null),
    zIndex: 3,
    ...theme.shadow.md,
  },
  sidebarRowSelected: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
  },
}));
