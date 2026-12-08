import { useWorkspaceRowPress } from "../../../modules/paseo-press-feedback";
import { SIDEBAR_CONTENT_END_INSET } from "@/components/sidebar/sidebar-metrics";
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
import { View, Text } from "react-native";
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
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleCheck from "lucide-react-native/icons/circle-check";
import CircleDashed from "lucide-react-native/icons/circle-dashed";
import CircleDot from "lucide-react-native/icons/circle-dot";
import CircleX from "lucide-react-native/icons/circle-x";
import Hourglass from "lucide-react-native/icons/hourglass";
import { useToast } from "@/contexts/toast-context";
import { SidebarListScroll, useSidebarGroupReveal } from "@/components/sidebar/sidebar-list-scroll";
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
import {
  SidebarSectionBody,
  SidebarSectionHeader,
} from "@/components/sidebar/sidebar-section-header";
import { useSidebarRowDensity } from "@/components/sidebar/display-preferences/model";
import type { SidebarRowDensity } from "@/components/sidebar/display-preferences/row-density";
import { SidebarDividedRow } from "@/components/sidebar/sidebar-row-divider";
import { sidebarRowMetrics } from "@/components/sidebar/sidebar-row-metrics";
import { sectionBodyLead, sectionBodyTail } from "@/components/sidebar/sidebar-metrics";
import { SidebarShowMoreLink } from "@/components/sidebar/sidebar-group-link";
import { SidebarGroupChevron, sidebarGroupStyles } from "@/components/sidebar/sidebar-group-header";
import { WorkspacesSectionHeader } from "@/components/sidebar/workspaces-section-header";
import {
  arrangeInboxItems,
  buildInboxListItems,
  inboxListItemKey,
  resolveInboxDrop,
  type InboxListItem,
} from "@/components/sidebar/inbox-pin-drop";
import {
  selectCollapsedRow,
  selectSidebarGroupVisibility,
} from "@/components/sidebar/sidebar-group-visibility";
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
const waitingGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "waiting" }) ?? undefined,
}));

const ThemedCircleAlert = withUnistyles(CircleAlert);
const ThemedCircleCheck = withUnistyles(CircleCheck);
const ThemedCircleDashed = withUnistyles(CircleDashed);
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
  const workspacesCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.collapsedWorkspaces,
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
    hiddenCount: hiddenPinnedWorkspaceCount,
  } = useLimitedSidebarGroup({
    items: pinnedWorkspaces,
    selection: activeWorkspaceSelection,
    expanded: pinnedWorkspacesExpanded,
    collapsed: pinnedCollapsed,
  });
  const workspacesPeek = useMemo(
    () =>
      workspacesCollapsed
        ? selectCollapsedRow(
            groups.flatMap((group) => group.rows),
            activeWorkspaceSelection,
          )
        : null,
    [activeWorkspaceSelection, groups, workspacesCollapsed],
  );

  const visibleOrderInputRef = useRef({
    workspacesCollapsed,
    workspacesPeek,
    leadingPinnedWorkspace,
    visiblePinnedWorkspaces,
    groups,
    collapsedWorkspaceGroupKeys,
    expandedGroupKeys,
    activeWorkspaceSelection,
  });
  visibleOrderInputRef.current = {
    workspacesCollapsed,
    workspacesPeek,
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
      if (current.leadingPinnedWorkspace) {
        keys.push(current.leadingPinnedWorkspace.workspaceKey);
      }
      for (const item of current.visiblePinnedWorkspaces) {
        keys.push(item.workspaceKey);
      }
      if (current.workspacesPeek) {
        keys.push(current.workspacesPeek.workspaceKey);
        return keys;
      }
      if (current.workspacesCollapsed) return keys;
      for (const group of current.groups) {
        const { leadingItem, visibleItems } = selectSidebarGroupVisibility({
          items: group.rows,
          selection: current.activeWorkspaceSelection,
          expanded: current.expandedGroupKeys.has(group.key),
          // A group with no header has nothing to collapse it with.
          collapsed: isSidebarWorkspaceGroupCollapsed(group, current.collapsedWorkspaceGroupKeys),
          policy: groupVisibilityPolicy(group),
        });
        if (leadingItem) keys.push(leadingItem.workspaceKey);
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
  // Inbox's main list shares one drag list with Pinned. A folded Workspaces section has no rows
  // to drag, so it draws like every other grouping.
  const pinDropGroup = findPinDropGroup(groups, sidebarFilterEmpty || workspacesCollapsed);
  const listedGroups = pinDropGroup ? groups.filter((group) => group !== pinDropGroup) : groups;
  const groupList = sidebarFilterEmpty ? (
    <SidebarFilterEmptyState />
  ) : (
    <StatusGroupList
      groups={listedGroups}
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
  );
  const hasDockedGroups = listedGroups.some((group) => group.docked);
  const workspacesPeekBody = workspacesPeek ? (
    <SidebarSectionBody first="row" last="row">
      {renderPinnedWorkspaceRow(workspacesPeek)}
    </SidebarSectionBody>
  ) : null;
  const content = pinDropGroup ? (
    <>
      <InboxPinnableList
        group={pinDropGroup}
        pinnedWorkspaces={pinnedWorkspaces}
        leadingPinnedWorkspace={leadingPinnedWorkspace}
        visiblePinnedWorkspaces={visiblePinnedWorkspaces}
        canTogglePinnedWorkspaces={canTogglePinnedWorkspaces}
        hiddenPinnedWorkspaceCount={hiddenPinnedWorkspaceCount}
        pinnedWorkspacesExpanded={pinnedWorkspacesExpanded}
        onTogglePinnedWorkspacesExpanded={togglePinnedWorkspacesExpanded}
        pinnedCollapsed={pinnedCollapsed}
        onTogglePinnedCollapsed={togglePinnedCollapsed}
        rowsExpanded={expandedGroupKeys.has(pinDropGroup.key)}
        onToggleRowsExpanded={toggleGroupWorkspacesExpanded}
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
      {listedGroups.length > 0 ? (
        <View style={hasDockedGroups ? styles.dockingBody : undefined}>{groupList}</View>
      ) : null}
    </>
  ) : (
    <>
      {pinnedWorkspaces.length > 0 ? (
        <View testID="sidebar-pinned-section">
          <SidebarSectionHeader
            title={t("sidebar.pinned.title")}
            collapsed={pinnedCollapsed}
            onToggle={togglePinnedCollapsed}
            ruled={false}
            testID="sidebar-pinned-section-header"
          />
          {pinnedCollapsed && !leadingPinnedWorkspace ? null : (
            <SidebarSectionBody first="row" last={canTogglePinnedWorkspaces ? "link" : "row"}>
              {leadingPinnedWorkspace ? renderPinnedWorkspaceRow(leadingPinnedWorkspace) : null}
              {pinnedCollapsed ? null : (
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
              )}
              {canTogglePinnedWorkspaces ? (
                <SidebarShowMoreLink
                  expanded={pinnedWorkspacesExpanded}
                  hiddenCount={hiddenPinnedWorkspaceCount}
                  onPress={togglePinnedWorkspacesExpanded}
                  testID="sidebar-pinned-show-more"
                />
              ) : null}
            </SidebarSectionBody>
          )}
        </View>
      ) : null}
      <WorkspacesSectionHeader ruled={pinnedWorkspaces.length > 0} />
      {workspacesCollapsed ? (
        workspacesPeekBody
      ) : (
        <SidebarSectionBody first={firstGroupItemKind(groups)} grow={hasDockedGroups}>
          {groupList}
        </SidebarSectionBody>
      )}
    </>
  );

  return (
    <SeparatorFade edges="both" style={styles.container}>
      <SidebarListScroll
        testID="sidebar-status-list-scroll"
        scrollStyle={!separatorLines && hiddenSeparatorStyles.fadeBoth}
      >
        {content}
      </SidebarListScroll>
    </SeparatorFade>
  );
}

function findPinDropGroup(
  groups: readonly SidebarWorkspaceGroup[],
  unavailable: boolean,
): SidebarWorkspaceGroup | undefined {
  return unavailable ? undefined : groups.find((group) => group.dragToPin);
}

/** What the Workspaces body starts with: a group header, or rows of a headerless group. */
function firstGroupItemKind(groups: readonly SidebarWorkspaceGroup[]): "groupHeader" | "row" {
  const first = groups[0];
  return first && first.header.kind !== "none" ? "groupHeader" : "row";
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
  hiddenPinnedWorkspaceCount,
  pinnedWorkspacesExpanded,
  onTogglePinnedWorkspacesExpanded,
  pinnedCollapsed,
  onTogglePinnedCollapsed,
  rowsExpanded,
  onToggleRowsExpanded,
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
  hiddenPinnedWorkspaceCount: number;
  pinnedWorkspacesExpanded: boolean;
  onTogglePinnedWorkspacesExpanded: () => void;
  pinnedCollapsed: boolean;
  onTogglePinnedCollapsed: () => void;
  rowsExpanded: boolean;
  onToggleRowsExpanded: (groupKey: string) => void;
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
  const {
    visibleItems: visibleRows,
    canToggle: canToggleRows,
    hiddenCount: hiddenRowCount,
  } = useLimitedSidebarGroup({
    items: group.rows,
    selection: activeWorkspaceSelection,
    expanded: rowsExpanded,
    collapsed: false,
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
      const next = data[index + 1];
      const follows = !isActive && previous?.kind === item.kind;
      // The flat list stands in for upstream's section bodies, so the first and last item of
      // each section carry the body's padding.
      const startsSection =
        previous?.kind === "pinnedHeader" || previous?.kind === "workspacesHeader";
      const endsPinned = next?.kind === "workspacesHeader";
      switch (item.kind) {
        case "pinnedHeader":
          return (
            <SidebarSectionHeader
              title={t("sidebar.pinned.title")}
              collapsed={pinnedCollapsed}
              onToggle={onTogglePinnedCollapsed}
              ruled={false}
              testID="sidebar-pinned-section-header"
            />
          );
        case "pinned":
          return (
            <View
              style={[
                startsSection && styles.inboxPinnedLead,
                endsPinned && styles.inboxPinnedTail("row"),
              ]}
            >
              <SidebarDividedRow follows={follows}>
                {renderPinnedWorkspaceRow(item.workspace, {
                  drag,
                  isDragging: isActive,
                  dragHandleProps,
                })}
              </SidebarDividedRow>
            </View>
          );
        case "pinnedToggle":
          return (
            <View style={styles.inboxPinnedTail("link")}>
              <SidebarShowMoreLink
                expanded={pinnedWorkspacesExpanded}
                hiddenCount={hiddenPinnedWorkspaceCount}
                onPress={onTogglePinnedWorkspacesExpanded}
                testID="sidebar-pinned-show-more"
              />
            </View>
          );
        case "workspacesHeader":
          return <WorkspacesSectionHeader ruled={pinnedWorkspaces.length > 0} />;
        case "row": {
          const draggable = canPin(item.workspace);
          return (
            <View style={startsSection ? styles.inboxRowsLead : undefined}>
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
                    drag={draggable ? drag : undefined}
                    isDragging={isActive}
                    dragHandleProps={draggable ? dragHandleProps : undefined}
                  />
                </SwipeToSettleRow>
              </SidebarDividedRow>
            </View>
          );
        }
        case "rowsToggle":
          return (
            <SidebarShowMoreLink
              expanded={rowsExpanded}
              hiddenCount={hiddenRowCount}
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
      hiddenPinnedWorkspaceCount,
      hiddenRowCount,
      hostBadgeByServerId,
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
    <View style={[sidebarGroupStyles.block, styles.groupBlockDensity(rowDensity)]}>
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
  collapsed: collapsedByHeader,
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
  // A group with no header has nothing to collapse it with.
  const hasHeader = group.header.kind !== "none";
  const collapsed = hasHeader && collapsedByHeader;
  const groupReveal = useSidebarGroupReveal();
  const toggleWorkspacesExpanded = useCallback(
    () => onToggleWorkspacesExpanded(group.key),
    [group.key, onToggleWorkspacesExpanded],
  );
  const {
    leadingItem: leadingWorkspace,
    visibleItems: visibleWorkspaces,
    canToggle: canToggleWorkspaces,
    hiddenCount: hiddenWorkspaceCount,
  } = useLimitedSidebarGroup({
    items: group.rows,
    selection: activeWorkspaceSelection,
    expanded: workspacesExpanded,
    collapsed,
    policy: groupVisibilityPolicy(group),
  });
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
      />
    );
  }

  return (
    <View
      ref={groupReveal.ref}
      onLayout={groupReveal.onLayout}
      collapsable={false}
      style={[sidebarGroupStyles.block, styles.groupBlockDensity(rowDensity)]}
    >
      <GroupHeader group={group} collapsed={collapsed} onExpand={groupReveal.expanding} />
      {!collapsed || leadingWorkspace ? (
        <QuietGroupRowsContext.Provider value={group.quiet === true}>
          <View
            style={styles.statusWorkspaceListContainer}
            testID={`sidebar-status-group-rows-${group.key}`}
          >
            {leadingWorkspace ? renderWorkspaceRow(leadingWorkspace) : null}
            {visibleWorkspaces.map((workspace, index) => (
              <SidebarDividedRow
                key={workspace.workspaceKey}
                follows={index > 0 || leadingWorkspace !== null}
              >
                {renderWorkspaceRow(workspace)}
              </SidebarDividedRow>
            ))}
            {canToggleWorkspaces ? (
              <SidebarShowMoreLink
                expanded={workspacesExpanded}
                hiddenCount={hiddenWorkspaceCount}
                onPress={toggleWorkspacesExpanded}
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
  onExpand,
}: {
  group: SidebarWorkspaceGroup;
  bucket: StatusGroupKey;
  collapsed: boolean;
  onExpand: () => void;
}) {
  const { t } = useTranslation();
  const [isHovered, setIsHovered] = useState(false);
  const rowDensity = useSidebarRowDensity();
  const toggleWorkspaceGroupCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.toggleWorkspaceGroupCollapsed,
  );
  const handlePress = useCallback(() => {
    if (collapsed) onExpand();
    toggleWorkspaceGroupCollapsed(group.key);
  }, [collapsed, group.key, onExpand, toggleWorkspaceGroupCollapsed]);
  const handleHoverIn = useCallback(() => setIsHovered(true), []);
  const handleHoverOut = useCallback(() => setIsHovered(false), []);
  const rowStyle = useMemo(
    () => [
      sidebarGroupStyles.header,
      styles.groupHeaderDensity(rowDensity),
      isHovered && sidebarGroupStyles.headerHovered,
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
        aria-expanded={!collapsed}
        style={rowStyle}
        highlightStyle={sidebarGroupStyles.headerPressed}
        onPress={handlePress}
        testID={`sidebar-status-group-${group.key}`}
      >
        <View style={styles.statusGroupLeadingVisualSlot}>
          <StatusGroupIcon bucket={bucket} />
        </View>
        <Text style={sidebarGroupStyles.name} numberOfLines={1}>
          {group.label}
        </Text>
        <SidebarGroupChevron collapsed={collapsed} />
      </Pressable>
    </View>
  );
}

function GroupHeader({
  group,
  collapsed,
  onExpand,
}: {
  group: SidebarWorkspaceGroup;
  collapsed: boolean;
  onExpand: () => void;
}) {
  switch (group.header.kind) {
    case "none":
      return null;
    case "minimal":
      return <MinimalGroupHeader group={group} collapsed={collapsed} onExpand={onExpand} />;
    case "status":
      return (
        <StatusGroupHeader
          group={group}
          bucket={group.header.bucket}
          collapsed={collapsed}
          onExpand={onExpand}
        />
      );
  }
}

/** A muted label, its count and a chevron, for groups that ask nothing of you. */
function MinimalGroupHeader({
  group,
  collapsed,
  onExpand,
}: {
  group: SidebarWorkspaceGroup;
  collapsed: boolean;
  onExpand: () => void;
}) {
  const { t } = useTranslation();
  const [isHovered, setIsHovered] = useState(false);
  const rowDensity = useSidebarRowDensity();
  const toggleWorkspaceGroupCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.toggleWorkspaceGroupCollapsed,
  );
  const handlePress = useCallback(() => {
    if (collapsed) onExpand();
    toggleWorkspaceGroupCollapsed(group.key);
  }, [collapsed, group.key, onExpand, toggleWorkspaceGroupCollapsed]);
  const handleHoverIn = useCallback(() => setIsHovered(true), []);
  const handleHoverOut = useCallback(() => setIsHovered(false), []);
  const rowStyle = useMemo(
    () => [
      sidebarGroupStyles.header,
      styles.groupHeaderDensity(rowDensity),
      isHovered && sidebarGroupStyles.headerHovered,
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
        aria-expanded={!collapsed}
        style={rowStyle}
        highlightStyle={sidebarGroupStyles.headerPressed}
        onPress={handlePress}
        testID={`sidebar-status-group-${group.key}`}
      >
        <Text style={sidebarGroupStyles.name} numberOfLines={1}>
          {group.label}
        </Text>
        <Text style={styles.minimalGroupCount}>{group.rows.length}</Text>
        <SidebarGroupChevron collapsed={collapsed} />
      </Pressable>
    </View>
  );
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
    case "waiting":
      // The dashed circle teaches what the dashed ring on a waiting row means.
      return <ThemedCircleDashed uniProps={waitingGroupIconProps} />;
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
  isDragging,
  rowDensity,
  quiet,
}: {
  selected: boolean;
  isHovered: boolean;
  isDragging: boolean;
  rowDensity: SidebarRowDensity;
  /** Settled rows sit faded and gray until hovered or opened. */
  quiet: boolean;
}) {
  return [
    styles.workspaceRow,
    styles.workspaceRowDensity(rowDensity),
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
  // Lets the dock spacer push docked groups to the bottom while everything fits.
  dockingBody: {
    flexGrow: 1,
  },
  // Comfortable keeps the shared group geometry; compact and dense close it up like the rows.
  groupBlockDensity: (rowDensity: SidebarRowDensity) =>
    rowDensity === "comfortable"
      ? {}
      : { paddingBottom: sidebarRowMetrics(theme, rowDensity).groupGap },
  groupHeaderDensity: (rowDensity: SidebarRowDensity) =>
    rowDensity === "comfortable"
      ? {}
      : { minHeight: sidebarRowMetrics(theme, rowDensity).row.minHeight },
  statusWorkspaceListContainer: {},
  dockSpacer: {
    flexGrow: 1,
    minHeight: theme.spacing[2],
  },
  // The count sits at the trailing edge, just before the chevron.
  minimalGroupCount: {
    marginLeft: "auto",
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
  },
  // The inbox drag list is flat, so its section bodies pad their first and last items here.
  inboxPinnedLead: { paddingTop: sectionBodyLead("row") },
  inboxPinnedTail: (last: "row" | "link") => ({ paddingBottom: sectionBodyTail(last) }),
  inboxRowsLead: { paddingTop: sectionBodyLead("row") },
  statusGroupLeadingVisualSlot: {
    position: "relative",
    width: densityIconBox("md"),
    height: densityIconBox("md"),
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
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
    paddingRight: SIDEBAR_CONTENT_END_INSET,
    borderRadius: theme.borderRadius.lg,
    flexDirection: "column",
    alignItems: "stretch",
    // Centred like the project list's rows, so a touch row's title sits where theirs does.
    justifyContent: "center",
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
