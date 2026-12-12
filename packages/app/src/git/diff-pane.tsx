import type { DiffFileHeader } from "@/git/diff-snapshot";
import { buildDiffTree, collectDirPaths, compressSingleChildChains } from "@/git/diff-tree";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { floatingActionsClearance } from "@/components/ui/floating-action-button";
import { useState, useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { TreeRail } from "@/components/tree-rail";
import { TreeRailToggle } from "@/components/tree-rail-toggle";
import { DiffStat } from "@/components/diff-stat";
import {
  View,
  Text,
  Pressable,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { SeparatorFade, type SeparatorFadeProps } from "@/components/separator-fade";
import { hiddenSeparatorStyles } from "@/components/separator-lines";
import type { Theme } from "@/styles/theme";
import { useIsCompactFormFactor } from "@/constants/layout";
import AlignJustify from "lucide-react-native/icons/text-align-justify";
import ArrowRight from "lucide-react-native/icons/arrow-right";
import Columns2 from "lucide-react-native/icons/columns-2";
import ExternalLink from "lucide-react-native/icons/external-link";
import FileDiff from "lucide-react-native/icons/file-diff";
import FlaskConical from "lucide-react-native/icons/flask-conical";
import ListChevronsDownUp from "lucide-react-native/icons/list-chevrons-down-up";
import ListChevronsUpDown from "lucide-react-native/icons/list-chevrons-up-down";
import Maximize from "lucide-react-native/icons/maximize";
import MoreHorizontal from "lucide-react-native/icons/ellipsis";
import Pilcrow from "lucide-react-native/icons/pilcrow";
import RotateCw from "lucide-react-native/icons/rotate-cw";
import WrapText from "lucide-react-native/icons/text-wrap";
import { type ParsedDiffFile } from "@/git/use-diff-query";
import type { ChangesState } from "@/panels/changes/state";
import { defaultChangesState } from "@/panels/changes/state";
import { ReviewCommentSheet, ReviewFeedbackAction } from "@/review";
import { DiffDocument, useDiffScrollStateRef, type WorkingDiffMode } from "@/git/diff-document";
import { DiffModeMenu } from "@/git/diff-mode-menu";
import type { WorkingDiffComparison } from "@/git/working-diff-comparison/state";
import { checkoutDiffCompareRefKey } from "@/git/diff-compare";
import { ChangedFilesTree } from "@/git/changed-files-tree";
import {
  buildPluginChangesMenuTarget,
  type PluginChangesMenuTarget,
} from "@/plugins/buttons/changes";
import { usePluginChangesMenu } from "@/plugins/buttons/view";
import { JUMP_TO_FILE_CLEARANCE, JumpToFile } from "@/git/jump-to-file";
import {
  selectPrHintFromStatus,
  type PrHint,
  useCheckoutPrStatusQuery,
} from "@/git/use-pr-status-query";
import { CommitsSection } from "@/git/commits-section/commits-section";
import { ChangelistsSection } from "@/git/changelists/changelists-section";
import {
  ChangelistsWarningBadge,
  type ChangelistsWarningModel,
} from "@/git/changelists/changelists-warning-badge";
import { useChangesChangelists } from "@/git/changelists/use-changelists";
import { useAppSettings } from "@/hooks/use-settings";
import { useChangesPreferences } from "@/hooks/use-changes-preferences";
import { useChangesWrapLines } from "@/hooks/use-wrap-lines";
import { withoutTestFiles } from "@/git/test-files";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { resolveWorktreeDiffFilePaths, resolveWorktreeScope } from "@/workspace/file-open";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { GitActionsSplitButton } from "@/git/actions-split-button";
import type { GitActions } from "@/git/policy";
import { BranchSwitcher } from "@/components/branch-switcher";
import { useGitActions } from "@/git/use-actions";
import { WorkspaceBaseBranchPicker } from "@/git/workspace-base-branch-picker";
import { GIT_ACTION_ICONS } from "@/git/action-icons";
import { buildForgeSignInCommand, getForgePresentation, type Forge } from "@/git/forge";
import { parseGitRemoteLocation } from "@getpaseo/protocol/git-remote";
import type { ForgeAuthState } from "@getpaseo/protocol/messages";
import { useCheckoutGitActionsStore } from "@/git/actions-store";
import { useToast } from "@/contexts/toast-context";
import { useSessionStore } from "@/stores/session-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Button } from "@/components/ui/button";
import {
  PaneContentToolbar,
  paneContentToolbarIconSize,
  paneContentToolbarIconButtonStyle,
  paneContentToolbarTrailingPadding,
  type ToolbarTrailingControl,
  ToolbarButton,
  ToolbarControls,
} from "@/components/ui/pane-content-toolbar";
import { extraMutedIconColorMapping } from "@/components/ui/icon-button-chrome";
import {
  isToolbarLabelTriggerHighlighted,
  ToolbarLabelTriggerIcon,
  toolbarLabelTriggerTextStyle,
  toolbarLabelTriggerStyle,
} from "@/components/ui/toolbar-label-trigger";
import { FOCUSED_PANE_PLACEMENT, useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import type { WorkspaceTabPlacement } from "@/stores/workspace-layout-actions";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import { isWeb } from "@/constants/platform";
import { usePublishWorkingDiffAttachment, useWorkingDiff } from "@/git/use-working-diff";
import type { CheckoutStatusPayload } from "@/git/use-status-query";
import { DiffTooLargeState } from "@/git/diff-too-large-state";
import { useWorkspaceFileActions } from "@/workspace/file-actions";
import { PullRequestStateIcon } from "@/git/pull-request-state-icon";
import { openForgeUrl } from "@/git/open-forge-url";
import { openWorkspacePullRequest } from "@/workspace-tabs/open-supporting-view";
import { useRetainedPanelActive } from "@/components/retained-panel";
import type { PullRequestOpenLocation } from "@/hooks/use-settings";

export type { GitActionId, GitAction, GitActions } from "@/git/policy";

export function resolveDiffLayout(
  layout: "unified" | "split",
  canUseSplitLayout: boolean,
): "unified" | "split" {
  return canUseSplitLayout ? layout : "unified";
}

function computeSelectedDiffStat(
  files: ParsedDiffFile[],
  isLoading: boolean,
): { additions: number; deletions: number } | null {
  if (isLoading) {
    return null;
  }
  return files.reduce(
    (total, file) => ({
      additions: total.additions + file.additions,
      deletions: total.deletions + file.deletions,
    }),
    { additions: 0, deletions: 0 },
  );
}

function useDiscardChangesAction({
  serverId,
  cwd,
  diffMode,
  visibleTreeFiles,
  hasHiddenChangelistFiles,
}: {
  serverId: string;
  cwd: string;
  diffMode: WorkingDiffComparison["kind"];
  visibleTreeFiles?: readonly DiffFileHeader[];
  hasHiddenChangelistFiles?: boolean;
}): ((path: string, oldPath?: string) => void) | undefined {
  const { t } = useTranslation();
  const toast = useToast();
  const discardChanges = useCheckoutGitActionsStore((state) => state.discardChanges);
  // COMPAT(checkoutDiscardChanges): added in v0.3.0, remove gate after 2027-02-08.
  const discardSupported = useSessionStore(
    (s) => s.sessions[serverId]?.serverInfo?.features?.checkoutDiscardChanges === true,
  );
  const discardPath = useCallback(
    async (path: string, oldPath?: string) => {
      const confirmed = await confirmDialog({
        title: t("workspace.fileActions.confirmRevert.title"),
        message: t("workspace.fileActions.confirmRevert.message", { name: path }),
        confirmLabel: t("workspace.fileActions.confirmRevert.confirm"),
        cancelLabel: t("workspace.fileActions.confirmRevert.cancel"),
        destructive: true,
      });
      if (!confirmed) {
        return;
      }
      // When changelists hide files inside a folder, reverting that folder must target only
      // its visible files so hidden tracked/untracked changelist edits are never wiped.
      let targetPaths = oldPath ? [path, oldPath] : [path];
      if (hasHiddenChangelistFiles && !oldPath && visibleTreeFiles) {
        const folderPrefix = `${path.replace(/\/+$/, "")}/`;
        const visibleInFolder = visibleTreeFiles.filter((file) =>
          file.path.startsWith(folderPrefix),
        );
        if (visibleInFolder.length > 0) {
          targetPaths = visibleInFolder.flatMap((file) =>
            file.oldPath ? [file.path, file.oldPath] : [file.path],
          );
        }
      }
      try {
        await discardChanges({
          serverId,
          cwd,
          paths: targetPaths,
        });
      } catch (cause) {
        toast.error(
          cause instanceof Error ? cause.message : t("workspace.fileActions.confirmRevert.failed"),
        );
      }
    },
    [cwd, discardChanges, hasHiddenChangelistFiles, serverId, t, toast, visibleTreeFiles],
  );
  const handleDiscardPath = useCallback(
    (path: string, oldPath?: string) => {
      void discardPath(path, oldPath);
    },
    [discardPath],
  );
  return discardSupported && diffMode === "uncommitted" ? handleDiscardPath : undefined;
}

interface ChangesSurfaceProps {
  serverId: string;
  workspaceId?: string | null;
  cwd: string;
  enabled?: boolean;
  presentation?: ChangesPresentation;
  focusPath?: string;
  focusRequestId?: number;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onSelectDiffFile?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  state?: ChangesState;
  onStateChange?: (state: ChangesState) => void;
}

type PressableStyleFn = (
  state: PressableStateCallbackType & { hovered?: boolean; open?: boolean },
) => StyleProp<ViewStyle>;

const foregroundMutedIconColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);
const ThemedAlignJustify = withUnistyles(AlignJustify);
const ThemedArrowRight = withUnistyles(ArrowRight);
const ThemedColumns2 = withUnistyles(Columns2);
const ThemedPilcrow = withUnistyles(Pilcrow);
const ThemedWrapText = withUnistyles(WrapText);
const ThemedFlaskConical = withUnistyles(FlaskConical);
const ThemedListChevronsDownUp = withUnistyles(ListChevronsDownUp);
const ThemedListChevronsUpDown = withUnistyles(ListChevronsUpDown);
const ThemedMaximize = withUnistyles(Maximize);
const noopStateChange = () => {};
const ThemedMoreHorizontal = withUnistyles(MoreHorizontal);
const ThemedExternalLink = withUnistyles(ExternalLink);
const ThemedFileDiff = withUnistyles(FileDiff);
const DIFF_OPTIONS_WHITESPACE_ICON = (
  <ThemedPilcrow size={14} uniProps={foregroundMutedIconColorMapping} />
);
const DIFF_OPTIONS_TEST_FILES_ICON = (
  <ThemedFlaskConical size={14} uniProps={foregroundMutedIconColorMapping} />
);
const DIFF_OPTIONS_WRAP_ICON = (
  <ThemedWrapText size={14} uniProps={foregroundMutedIconColorMapping} />
);
const DIFF_OPTIONS_SPLIT_ICON = (
  <ThemedColumns2 size={14} uniProps={foregroundMutedIconColorMapping} />
);
const DIFF_OPTIONS_COLLAPSE_ICON = (
  <ThemedListChevronsDownUp size={14} uniProps={foregroundMutedIconColorMapping} />
);
const DIFF_OPTIONS_EXPAND_ICON = (
  <ThemedListChevronsUpDown size={14} uniProps={foregroundMutedIconColorMapping} />
);
const DIFF_OPTIONS_CHANGES_TAB_ICON = (
  <ThemedMaximize size={14} uniProps={foregroundMutedIconColorMapping} />
);
const DIFF_OPTIONS_INLINE_DIFF_ICON = (
  <ThemedFileDiff size={14} uniProps={foregroundMutedIconColorMapping} />
);

interface DiffLayoutToggleProps {
  layout: "unified" | "split";
  isMobile: boolean;
  testID?: string;
  toggleStyle?: PressableStyleFn;
  onToggle: () => void;
}
export function DiffLayoutToggle({
  layout,
  isMobile,
  testID = "changes-toggle-layout",
  toggleStyle,
  onToggle,
}: DiffLayoutToggleProps) {
  const defaultToggleStyle = useMemo(
    () => buildToggleButtonStyle(false, undefined, isMobile),
    [isMobile],
  );
  const { t } = useTranslation();
  const label =
    layout === "unified"
      ? t("workspace.git.diff.switchToSplit")
      : t("workspace.git.diff.switchToUnified");
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          testID={testID}
          onPress={onToggle}
          style={toggleStyle ?? defaultToggleStyle}
        >
          {layout === "unified" ? (
            <ThemedColumns2 size={isMobile ? 18 : 14} uniProps={foregroundMutedIconColorMapping} />
          ) : (
            <ThemedAlignJustify
              size={isMobile ? 18 : 14}
              uniProps={foregroundMutedIconColorMapping}
            />
          )}
        </Pressable>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <Text style={styles.tooltipText}>{label}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

type ChangesPresentation = "combined" | "tree" | "diff";

interface ChangesToolbarRefreshAction {
  isRefreshing: boolean;
  onRefresh: () => void;
}

interface ChangesToolbarToggle {
  value: boolean;
  onToggle: () => void;
}

interface ChangesToolbarDiffOptions {
  collapse: {
    allFilesCollapsed: boolean;
    onCollapseAll: () => void;
    onExpandAll: () => void;
  } | null;
  layout: {
    value: "unified" | "split";
    onToggle: () => void;
  } | null;
  hideWhitespace: boolean;
  wrapLines: boolean;
  onToggleHideWhitespace: () => void;
  onToggleWrapLines: () => void;
}

/** Collapse all and Expand all, each its own menu row. */
interface ChangesToolbarFoldAll {
  onCollapseAll: () => void;
  onExpandAll: () => void;
}

type ChangesToolbarMode =
  | {
      kind: "tree";
      onOpenDiff: () => void;
      folders: ChangesToolbarFoldAll | null;
      inlineDiff: ChangesToolbarToggle | null;
      hideTestFiles: ChangesToolbarToggle;
      refresh: ChangesToolbarRefreshAction | null;
      pluginChanges: PluginChangesMenuTarget | null;
    }
  | {
      kind: "diff";
      options: ChangesToolbarDiffOptions;
      refresh: ChangesToolbarRefreshAction | null;
      hideTestFiles: ChangesToolbarToggle;
    }
  | {
      kind: "combined";
      options: ChangesToolbarDiffOptions;
      refresh: ChangesToolbarRefreshAction | null;
      treeToggle: { visible: boolean; onToggle: () => void } | null;
      inlineDiff: ChangesToolbarToggle | null;
      hideTestFiles: ChangesToolbarToggle;
      pluginChanges: PluginChangesMenuTarget | null;
    };

function buildChangesToolbarMode(input: {
  presentation: ChangesPresentation;
  compact: boolean;
  hasChanges: boolean;
  canUseSplitLayout: boolean;
  refreshSupported: boolean;
  isRefreshing: boolean;
  layout: "unified" | "split";
  hideWhitespace: boolean;
  wrapLines: boolean;
  treeVisible: boolean;
  onOpenDiff: () => void;
  inlineDiff: ChangesToolbarToggle | null;
  hideTestFiles: ChangesToolbarToggle;
  pluginChanges: PluginChangesMenuTarget | null;
  onRefresh: () => void;
  onCollapseAll: () => void;
  onExpandAll: () => void;
  allFilesCollapsed: boolean;
  folders: ChangesToolbarFoldAll | null;
  onToggleLayout: () => void;
  onToggleHideWhitespace: () => void;
  onToggleWrapLines: () => void;
  onToggleTree: () => void;
}): ChangesToolbarMode {
  const refresh = input.refreshSupported
    ? { isRefreshing: input.isRefreshing, onRefresh: input.onRefresh }
    : null;
  if (input.presentation === "tree") {
    return {
      kind: "tree",
      onOpenDiff: input.onOpenDiff,
      folders: input.folders,
      inlineDiff: input.inlineDiff,
      hideTestFiles: input.hideTestFiles,
      refresh,
      pluginChanges: input.pluginChanges,
    };
  }
  const options: ChangesToolbarDiffOptions = {
    collapse: input.hasChanges
      ? {
          allFilesCollapsed: input.allFilesCollapsed,
          onCollapseAll: input.onCollapseAll,
          onExpandAll: input.onExpandAll,
        }
      : null,
    layout: input.canUseSplitLayout
      ? { value: input.layout, onToggle: input.onToggleLayout }
      : null,
    hideWhitespace: input.hideWhitespace,
    wrapLines: input.wrapLines,
    onToggleHideWhitespace: input.onToggleHideWhitespace,
    onToggleWrapLines: input.onToggleWrapLines,
  };
  if (input.presentation === "diff") {
    return { kind: "diff", options, refresh, hideTestFiles: input.hideTestFiles };
  }
  return {
    kind: "combined",
    options,
    refresh,
    treeToggle:
      !input.compact && input.hasChanges
        ? { visible: input.treeVisible, onToggle: input.onToggleTree }
        : null,
    inlineDiff: input.inlineDiff,
    hideTestFiles: input.hideTestFiles,
    pluginChanges: input.pluginChanges,
  };
}

interface ChangesPullRequestLinkModel extends Pick<PrHint, "forge" | "number" | "state" | "url"> {
  onOpen: () => void;
}

interface ChangesRepositoryToolbarModel {
  baseRef: string | null;
  hasRemote: boolean;
  isWorktree: boolean;
  branchName: string | null;
  cwd: string;
  gitActions: GitActions | null;
  pullRequest: ChangesPullRequestLinkModel | null;
  serverId: string;
  workspaceId?: string | null;
}

interface ChangesComparisonToolbarModel {
  committedDescription?: string;
  comparison: WorkingDiffComparison;
  cwd: string;
  mode: ChangesToolbarMode;
  revisionsSupported: boolean;
  turnsSupported: boolean;
  selectedDiffStat: { additions: number; deletions: number } | null;
  changelistsWarning?: ChangelistsWarningModel | null;
  serverId: string;
  onSelectComparison: (comparison: WorkingDiffComparison) => void;
}

interface ChangesHeaderProps {
  compact: boolean;
  repository: ChangesRepositoryToolbarModel;
  comparison: ChangesComparisonToolbarModel;
  sidebarSurface: boolean;
}

interface BuildChangesHeaderModelInput {
  baseRef: string | null;
  hasRemote: boolean;
  isWorktree: boolean;
  branchName: string | null;
  committedDescription?: string;
  compact: boolean;
  comparison: WorkingDiffComparison;
  cwd: string;
  gitActions: GitActions;
  mode: ChangesToolbarMode;
  onOpenPullRequest: () => void;
  onSelectComparison: (comparison: WorkingDiffComparison) => void;
  pullRequest: PrHint | null;
  revisionsSupported: boolean;
  turnsSupported: boolean;
  selectedDiffStat: { additions: number; deletions: number } | null;
  changelistsWarning?: ChangelistsWarningModel | null;
  serverId: string;
  workspaceId?: string | null;
}

function buildChangesHeaderModel(input: BuildChangesHeaderModelInput): {
  repository: ChangesRepositoryToolbarModel;
  comparison: ChangesComparisonToolbarModel;
} {
  return {
    repository: {
      baseRef: input.baseRef,
      hasRemote: input.hasRemote,
      isWorktree: input.isWorktree,
      branchName: input.branchName,
      cwd: input.cwd,
      gitActions: input.compact ? input.gitActions : null,
      pullRequest: input.pullRequest
        ? { ...input.pullRequest, onOpen: input.onOpenPullRequest }
        : null,
      serverId: input.serverId,
      workspaceId: input.workspaceId,
    },
    comparison: {
      committedDescription: input.committedDescription,
      comparison: input.comparison,
      cwd: input.cwd,
      mode: input.mode,
      revisionsSupported: input.revisionsSupported,
      turnsSupported: input.turnsSupported,
      selectedDiffStat: input.selectedDiffStat,
      changelistsWarning: input.changelistsWarning ?? null,
      serverId: input.serverId,
      onSelectComparison: input.onSelectComparison,
    },
  };
}

// Presentation resolves into these two capability models before rendering. The rows
// never infer which host or Changes presentation produced them.
function ChangesHeader({ compact, repository, comparison, sidebarSurface }: ChangesHeaderProps) {
  if (comparison.mode.kind === "diff") {
    return (
      <ChangesDiffOnlyToolbar
        compact={compact}
        mode={comparison.mode}
        sidebarSurface={sidebarSurface}
      />
    );
  }
  return (
    <View>
      <ChangesRepositoryToolbar
        compact={compact}
        model={repository}
        sidebarSurface={sidebarSurface}
      />
      <ChangesComparisonToolbar
        compact={compact}
        model={comparison}
        sidebarSurface={sidebarSurface}
      />
    </View>
  );
}

function ChangesDiffOnlyToolbar({
  compact,
  mode,
  sidebarSurface,
}: {
  compact: boolean;
  mode: Extract<ChangesToolbarMode, { kind: "diff" }>;
  sidebarSurface: boolean;
}) {
  return (
    <ChangesToolbarRow
      compact={compact}
      sidebarSurface={sidebarSurface}
      testID="changes-header"
      trailing="glyph"
    >
      <ChangesToolbarLeading />
      <ChangesToolbarTrailing>
        <ChangesToolbarActions mode={mode} compact={compact} />
      </ChangesToolbarTrailing>
    </ChangesToolbarRow>
  );
}

function ChangesToolbarRow({
  children,
  compact,
  sidebarSurface,
  testID,
  trailing,
}: {
  children: ReactNode;
  compact: boolean;
  sidebarSurface: boolean;
  testID: string;
  /** What the row's last control paints, so it can pad to the shared trailing rail. */
  trailing: ToolbarTrailingControl;
}) {
  const toolbarStyle = useMemo(
    () => [
      styles.changesToolbar,
      { paddingRight: paneContentToolbarTrailingPadding(compact, trailing) },
      sidebarSurface ? styles.changesToolbarSidebar : null,
    ],
    [compact, sidebarSurface, trailing],
  );
  return (
    <PaneContentToolbar style={toolbarStyle} testID={testID}>
      {children}
    </PaneContentToolbar>
  );
}

function ChangesToolbarLeading({ children }: { children?: ReactNode }) {
  return <View style={styles.changesToolbarIdentity}>{children}</View>;
}

function ChangesToolbarTrailing({ children }: { children: ReactNode }) {
  return <ToolbarControls style={styles.changesToolbarControls}>{children}</ToolbarControls>;
}

function isManagedWorktree(status: { isPaseoOwnedWorktree?: boolean } | null | undefined): boolean {
  return status?.isPaseoOwnedWorktree === true;
}

function ChangesRepositoryToolbar({
  compact,
  model,
  sidebarSurface,
}: {
  compact: boolean;
  model: ChangesRepositoryToolbarModel;
  sidebarSurface: boolean;
}) {
  return (
    <ChangesToolbarRow
      compact={compact}
      sidebarSurface={sidebarSurface}
      testID="changes-repository-header"
      trailing={model.gitActions ? "framed" : "glyph"}
    >
      <ChangesToolbarLeading>
        <BranchSwitcher
          currentBranchName={model.branchName}
          serverId={model.serverId}
          workspaceId={model.workspaceId ?? model.cwd}
          workspaceDirectory={model.cwd}
          isGitCheckout
          testID="changes-branch-switcher"
        />
        {model.baseRef && model.isWorktree ? (
          <>
            <ThemedArrowRight size={14} uniProps={extraMutedIconColorMapping} />
            <WorkspaceBaseBranchPicker
              serverId={model.serverId}
              workspaceId={model.workspaceId}
              cwd={model.cwd}
              baseRef={model.baseRef}
              hasRemote={model.hasRemote}
            />
          </>
        ) : null}
      </ChangesToolbarLeading>
      <ChangesToolbarTrailing>
        {model.pullRequest ? (
          <>
            <ChangesPullRequestLink model={model.pullRequest} />
            <ChangesPullRequestExternalLink compact={compact} model={model.pullRequest} />
          </>
        ) : null}
        {model.gitActions ? <GitActionsSplitButton gitActions={model.gitActions} menuOnly /> : null}
      </ChangesToolbarTrailing>
    </ChangesToolbarRow>
  );
}

function ChangesPullRequestLink({ model }: { model: ChangesPullRequestLinkModel }) {
  const { t } = useTranslation();
  const presentation = getForgePresentation(model.forge);
  const label = `${presentation.numberPrefix}${model.number}`;
  return (
    <Tooltip delayDuration={300} enabledOnDesktop enabledOnMobile={false}>
      <TooltipTrigger
        testID="changes-open-pull-request"
        accessibilityRole="button"
        accessibilityLabel={`${t("panels.pullRequest.label")} ${label}`}
        onPress={model.onOpen}
        style={toolbarLabelTriggerStyle}
      >
        {(state) => {
          const highlighted = isToolbarLabelTriggerHighlighted(state);
          return (
            <>
              <ToolbarLabelTriggerIcon>
                <PullRequestStateIcon state={model.state} size={14} />
              </ToolbarLabelTriggerIcon>
              <Text style={toolbarLabelTriggerTextStyle(highlighted)}>{label}</Text>
            </>
          );
        }}
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <Text style={styles.tooltipText}>{t("panels.pullRequest.label")}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

function ChangesPullRequestExternalLink({
  compact,
  model,
}: {
  compact: boolean;
  model: ChangesPullRequestLinkModel;
}) {
  const { t } = useTranslation();
  const presentation = getForgePresentation(model.forge);
  const label = t("workspace.git.pr.actions.openOn", { brand: presentation.brandLabel });
  const handlePress = useCallback(() => {
    void openForgeUrl(model.url);
  }, [model.url]);
  return (
    <ToolbarButton
      compact={compact}
      label={label}
      onPress={handlePress}
      testID="changes-open-pull-request-external"
    >
      <ThemedExternalLink
        size={paneContentToolbarIconSize(compact)}
        uniProps={extraMutedIconColorMapping}
      />
    </ToolbarButton>
  );
}

function ChangesComparisonToolbar({
  compact,
  model,
  sidebarSurface,
}: {
  compact: boolean;
  model: ChangesComparisonToolbarModel;
  sidebarSurface: boolean;
}) {
  return (
    <ChangesToolbarRow
      compact={compact}
      sidebarSurface={sidebarSurface}
      testID="changes-header"
      trailing="glyph"
    >
      <ChangesToolbarLeading>
        <DiffModeMenu
          serverId={model.serverId}
          cwd={model.cwd}
          comparison={model.comparison}
          committedDescription={model.committedDescription}
          revisionsSupported={model.revisionsSupported}
          turnsSupported={model.turnsSupported}
          onSelect={model.onSelectComparison}
        />
        {model.selectedDiffStat ? (
          <DiffStat
            additions={model.selectedDiffStat.additions}
            deletions={model.selectedDiffStat.deletions}
            testID="changes-selected-diff-stat"
          />
        ) : null}
        {model.changelistsWarning ? (
          <ChangelistsWarningBadge model={model.changelistsWarning} />
        ) : null}
      </ChangesToolbarLeading>
      <ChangesToolbarTrailing>
        <ChangesToolbarActions mode={model.mode} compact={compact} />
      </ChangesToolbarTrailing>
    </ChangesToolbarRow>
  );
}

function ChangesToolbarActions({ mode, compact }: { mode: ChangesToolbarMode; compact: boolean }) {
  if (mode.kind === "tree") {
    return (
      <>
        {mode.refresh ? <ChangesRefreshButton refresh={mode.refresh} compact={compact} /> : null}
        <ChangesOptionsMenu mode={mode} compact={compact} />
      </>
    );
  }
  if (mode.kind === "diff") {
    return (
      <>
        {mode.refresh ? <ChangesRefreshButton refresh={mode.refresh} compact={compact} /> : null}
        <ChangesDiffToolbar options={mode.options} compact={compact} />
        <ChangesHideTestFilesButton toggle={mode.hideTestFiles} compact={compact} />
      </>
    );
  }
  return (
    <>
      {mode.treeToggle ? (
        <TreeRailToggle
          visible={mode.treeToggle.visible}
          testID="changes-toggle-tree"
          onToggle={mode.treeToggle.onToggle}
        />
      ) : null}
      {mode.refresh ? <ChangesRefreshButton refresh={mode.refresh} compact={compact} /> : null}
      <ChangesOptionsMenu mode={mode} compact={compact} />
    </>
  );
}

/** The Diff tab has no options menu, so its test file filter is a toolbar toggle. */
function ChangesHideTestFilesButton({
  toggle,
  compact,
}: {
  toggle: ChangesToolbarToggle;
  compact: boolean;
}) {
  const { t } = useTranslation();
  const label = toggle.value
    ? t("workspace.git.diff.showTestFiles")
    : t("workspace.git.diff.hideTestFiles");
  return (
    <ToolbarButton
      compact={compact}
      label={label}
      selected={toggle.value}
      testID="changes-toggle-hide-test-files"
      onPress={toggle.onToggle}
    >
      <ThemedFlaskConical
        size={paneContentToolbarIconSize(compact)}
        uniProps={extraMutedIconColorMapping}
      />
    </ToolbarButton>
  );
}

function ChangesDiffToolbar({
  options,
  compact,
}: {
  options: ChangesToolbarDiffOptions;
  compact: boolean;
}) {
  const { t } = useTranslation();
  const iconSize = paneContentToolbarIconSize(compact);
  const collapseLabel = t(
    options.collapse?.allFilesCollapsed
      ? "workspace.git.diff.expandAllFiles"
      : "workspace.git.diff.collapseAllFiles",
  );
  const whitespaceLabel = options.hideWhitespace
    ? t("workspace.git.diff.showWhitespace")
    : t("workspace.git.diff.hideWhitespace");
  const wrapLinesLabel = options.wrapLines
    ? t("workspace.git.diff.scrollLongLines")
    : t("workspace.git.diff.wrapLongLines");
  const layoutLabel =
    options.layout?.value === "split"
      ? t("workspace.git.diff.switchToUnified")
      : t("workspace.git.diff.switchToSplit");
  return (
    <>
      {options.collapse ? (
        <ToolbarButton
          compact={compact}
          label={collapseLabel}
          testID="changes-toggle-collapse-all"
          onPress={
            options.collapse.allFilesCollapsed
              ? options.collapse.onExpandAll
              : options.collapse.onCollapseAll
          }
        >
          {options.collapse.allFilesCollapsed ? (
            <ThemedListChevronsUpDown size={iconSize} uniProps={extraMutedIconColorMapping} />
          ) : (
            <ThemedListChevronsDownUp size={iconSize} uniProps={extraMutedIconColorMapping} />
          )}
        </ToolbarButton>
      ) : null}
      {options.layout ? (
        <ToolbarButton
          compact={compact}
          label={layoutLabel}
          selected={options.layout.value === "split"}
          testID="changes-toggle-layout"
          onPress={options.layout.onToggle}
        >
          <ThemedColumns2 size={iconSize} uniProps={extraMutedIconColorMapping} />
        </ToolbarButton>
      ) : null}
      <ToolbarButton
        compact={compact}
        label={whitespaceLabel}
        selected={options.hideWhitespace}
        testID="changes-toggle-whitespace"
        onPress={options.onToggleHideWhitespace}
      >
        <ThemedPilcrow size={iconSize} uniProps={extraMutedIconColorMapping} />
      </ToolbarButton>
      <ToolbarButton
        compact={compact}
        label={wrapLinesLabel}
        selected={options.wrapLines}
        testID="changes-toggle-wrap-lines"
        onPress={options.onToggleWrapLines}
      >
        <ThemedWrapText size={iconSize} uniProps={extraMutedIconColorMapping} />
      </ToolbarButton>
    </>
  );
}

function ChangesRefreshButton({
  refresh,
  compact,
}: {
  refresh: ChangesToolbarRefreshAction;
  compact: boolean;
}) {
  const { t } = useTranslation();
  const refreshLabel = refresh.isRefreshing
    ? t("workspace.git.diff.refreshing")
    : t("workspace.git.diff.refresh");
  return (
    <ToolbarButton
      label={refreshLabel}
      compact={compact}
      disabled={refresh.isRefreshing}
      testID="changes-refresh"
      onPress={refresh.onRefresh}
    >
      {refresh.isRefreshing ? (
        <ThemedLoadingSpinner
          size={paneContentToolbarIconSize(compact)}
          uniProps={extraMutedIconColorMapping}
        />
      ) : (
        <ThemedRotateCw
          size={paneContentToolbarIconSize(compact)}
          uniProps={extraMutedIconColorMapping}
        />
      )}
    </ToolbarButton>
  );
}

type ChangesOptionsMenuMode = Extract<ChangesToolbarMode, { kind: "tree" | "combined" }>;

function ChangesOptionsMenu({ mode, compact }: { mode: ChangesOptionsMenuMode; compact: boolean }) {
  const { t } = useTranslation();
  const optionsLabel = t("workspace.git.diff.options");
  const pluginMenu = usePluginChangesMenu(mode.pluginChanges);
  const content =
    mode.kind === "tree" ? (
      <ChangesTreeOptions
        onOpenDiff={mode.onOpenDiff}
        folders={mode.folders}
        inlineDiff={mode.inlineDiff}
      />
    ) : (
      <>
        <ChangesDiffOptions options={mode.options} />
        {mode.inlineDiff ? (
          <>
            <DropdownMenuSeparator />
            <ChangesInlineDiffOption toggle={mode.inlineDiff} />
          </>
        ) : null}
      </>
    );

  return (
    <DropdownMenu>
      <ToolbarButton
        kind="menu"
        label={optionsLabel}
        compact={compact}
        testID="changes-options-menu"
      >
        <ThemedMoreHorizontal
          size={paneContentToolbarIconSize(compact)}
          uniProps={extraMutedIconColorMapping}
        />
      </ToolbarButton>
      <DropdownMenuContent
        align="end"
        width={240}
        testID="changes-options-menu-content"
        pages={pluginMenu.pages}
      >
        {content}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          leading={DIFF_OPTIONS_TEST_FILES_ICON}
          selected={mode.hideTestFiles.value}
          testID="changes-toggle-hide-test-files"
          onSelect={mode.hideTestFiles.onToggle}
        >
          {t("workspace.git.diff.hideTestFiles")}
        </DropdownMenuItem>
        {pluginMenu.rows.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            {pluginMenu.rows}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ChangesTreeOptions({
  onOpenDiff,
  folders,
  inlineDiff,
}: {
  onOpenDiff: () => void;
  folders: ChangesToolbarFoldAll | null;
  inlineDiff: ChangesToolbarToggle | null;
}) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuItem
        leading={DIFF_OPTIONS_CHANGES_TAB_ICON}
        testID="changes-open-tab"
        onSelect={onOpenDiff}
      >
        {t("workspace.git.diff.openDiffTab")}
      </DropdownMenuItem>
      {folders ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            leading={DIFF_OPTIONS_COLLAPSE_ICON}
            testID="changes-collapse-all-folders"
            onSelect={folders.onCollapseAll}
          >
            {t("workspace.git.diff.collapseAllFolders")}
          </DropdownMenuItem>
          <DropdownMenuItem
            leading={DIFF_OPTIONS_EXPAND_ICON}
            testID="changes-expand-all-folders"
            onSelect={folders.onExpandAll}
          >
            {t("workspace.git.diff.expandAllFolders")}
          </DropdownMenuItem>
        </>
      ) : null}
      {inlineDiff ? (
        <>
          <DropdownMenuSeparator />
          <ChangesInlineDiffOption toggle={inlineDiff} />
        </>
      ) : null}
    </>
  );
}

function ChangesInlineDiffOption({ toggle }: { toggle: ChangesToolbarToggle }) {
  const { t } = useTranslation();
  return (
    <DropdownMenuItem
      leading={DIFF_OPTIONS_INLINE_DIFF_ICON}
      selected={toggle.value}
      testID="changes-toggle-inline-diff"
      onSelect={toggle.onToggle}
    >
      {t("workspace.git.diff.inlineDiff")}
    </DropdownMenuItem>
  );
}

function ChangesDiffOptions({ options }: { options: ChangesToolbarDiffOptions }) {
  const { t } = useTranslation();
  const whitespaceLabel = options.hideWhitespace
    ? t("workspace.git.diff.showWhitespace")
    : t("workspace.git.diff.hideWhitespace");
  const wrapLinesLabel = options.wrapLines
    ? t("workspace.git.diff.scrollLongLines")
    : t("workspace.git.diff.wrapLongLines");

  return (
    <>
      {options.collapse ? (
        <>
          <DropdownMenuItem
            leading={DIFF_OPTIONS_COLLAPSE_ICON}
            testID="changes-collapse-all-files"
            onSelect={options.collapse.onCollapseAll}
          >
            {t("workspace.git.diff.collapseAllFiles")}
          </DropdownMenuItem>
          <DropdownMenuItem
            leading={DIFF_OPTIONS_EXPAND_ICON}
            testID="changes-expand-all-files"
            onSelect={options.collapse.onExpandAll}
          >
            {t("workspace.git.diff.expandAllFiles")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      ) : null}
      {options.layout ? (
        <DropdownMenuItem
          leading={DIFF_OPTIONS_SPLIT_ICON}
          selected={options.layout.value === "split"}
          testID="changes-toggle-layout"
          onSelect={options.layout.onToggle}
        >
          {t("workspace.git.diff.split")}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem
        leading={DIFF_OPTIONS_WHITESPACE_ICON}
        selected={options.hideWhitespace}
        testID="changes-toggle-whitespace"
        onSelect={options.onToggleHideWhitespace}
      >
        {whitespaceLabel}
      </DropdownMenuItem>
      <DropdownMenuItem
        leading={DIFF_OPTIONS_WRAP_ICON}
        selected={options.wrapLines}
        testID="changes-toggle-wrap-lines"
        onSelect={options.onToggleWrapLines}
      >
        {wrapLinesLabel}
      </DropdownMenuItem>
    </>
  );
}

const ThemedRotateCw = withUnistyles(RotateCw);

interface DiffBodyContentProps {
  active: boolean;
  isStatusLoading: boolean;
  statusErrorMessage: string | null;
  notGit: boolean;
  isDiffLoading: boolean;
  diffErrorMessage: string | null;
  diffTooLarge: boolean;
  hasChanges: boolean;
  emptyMessage: string;
  emptyAction: ChangesEmptyAction | null;
  children: ReactNode;
  loadingLabel: string;
  checkingRepositoryLabel: string;
  notRepositoryLabel: string;
}

function DiffBodyContent({
  active,
  isStatusLoading,
  statusErrorMessage,
  notGit,
  isDiffLoading,
  diffErrorMessage,
  diffTooLarge,
  hasChanges,
  emptyMessage,
  emptyAction,
  children,
  checkingRepositoryLabel,
  loadingLabel,
  notRepositoryLabel,
}: DiffBodyContentProps) {
  if (isStatusLoading) {
    return (
      <View
        style={styles.loadingContainer}
        accessibilityRole="progressbar"
        accessibilityLabel={loadingLabel}
      >
        <ThemedLoadingSpinner size="large" uniProps={foregroundMutedIconColorMapping} />
        <Text style={styles.loadingText}>{checkingRepositoryLabel}</Text>
      </View>
    );
  }
  if (statusErrorMessage) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>{statusErrorMessage}</Text>
      </View>
    );
  }
  if (notGit) {
    return (
      <View style={styles.emptyContainer} testID="changes-not-git">
        <Text style={styles.emptyText}>{notRepositoryLabel}</Text>
      </View>
    );
  }
  if (isDiffLoading) {
    return (
      <View
        style={styles.loadingContainer}
        accessibilityRole="progressbar"
        accessibilityLabel={loadingLabel}
      >
        <ThemedLoadingSpinner size="large" uniProps={foregroundMutedIconColorMapping} />
      </View>
    );
  }
  if (diffTooLarge && !hasChanges) {
    return <DiffTooLargeState />;
  }
  if (diffErrorMessage) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>{diffErrorMessage}</Text>
      </View>
    );
  }
  if (!hasChanges) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptyText}>{emptyMessage}</Text>
        {emptyAction ? (
          <Button
            variant="ghost"
            size="sm"
            testID="changes-empty-switch-mode"
            onPress={emptyAction.onPress}
          >
            {emptyAction.label}
          </Button>
        ) : null}
      </View>
    );
  }
  if (!active) {
    return null;
  }
  return children;
}

function computeBaseRefLabel(baseRef: string | undefined, fallbackLabel: string): string {
  if (!baseRef) return fallbackLabel;
  const trimmed = baseRef.replace(/^refs\/(heads|remotes)\//, "").trim();
  return trimmed.startsWith("origin/") ? trimmed.slice("origin/".length) : trimmed;
}

function computeCommittedDiffDescription(
  branchLabel: string,
  baseRefLabel: string,
): string | undefined {
  if (!branchLabel || !baseRefLabel) {
    return undefined;
  }
  return branchLabel === baseRefLabel ? undefined : `${branchLabel} -> ${baseRefLabel}`;
}

interface ChangesEmptyAction {
  label: string;
  onPress: () => void;
}

function computeChangesEmptyAction(input: {
  hideWhitespace: boolean;
  diffMode: WorkingDiffComparison["kind"];
  status: CheckoutStatusPayload | null;
  seeUncommittedLabel: string;
  seeCommittedLabel: string;
  selectUncommitted: () => void;
  selectBase: () => void;
}): ChangesEmptyAction | null {
  if (input.hideWhitespace || !input.status?.isGit) {
    return null;
  }
  if (input.diffMode === "base" && input.status.isDirty) {
    return { label: input.seeUncommittedLabel, onPress: input.selectUncommitted };
  }
  if (input.diffMode === "uncommitted" && (input.status.aheadBehind?.ahead ?? 0) > 0) {
    return { label: input.seeCommittedLabel, onPress: input.selectBase };
  }
  return null;
}

interface ChangesEmptyState {
  emptyMessage: string;
  emptyAction: ChangesEmptyAction | null;
}

/** With test files hidden, an empty list says so and offers them back instead of "No changes". */
function resolveChangesEmptyState(input: {
  hiddenTestFileCount: number;
  testFilesHiddenLabel: string;
  showTestFilesLabel: string;
  noChangesLabel: string;
  onShowTestFiles: () => void;
  changesEmptyAction: ChangesEmptyAction | null;
}): ChangesEmptyState {
  if (input.hiddenTestFileCount === 0) {
    return { emptyMessage: input.noChangesLabel, emptyAction: input.changesEmptyAction };
  }
  return {
    emptyMessage: input.testFilesHiddenLabel,
    emptyAction: { label: input.showTestFilesLabel, onPress: input.onShowTestFiles },
  };
}

/**
 * How many files the body is listing right now. The tree presentation lists the tree whatever the
 * diff is doing; the others list the diff once it has loaded. Loading, error and not-a-repository
 * states list nothing.
 */
function shownFileCount(input: {
  presentation: ChangesPresentation;
  isStatusLoading: boolean;
  statusErrorMessage: string | null;
  notGit: boolean;
  isDiffLoading: boolean;
  diffErrorMessage: string | null;
  diffFileCount: number;
  treeFileCount: number;
}): number {
  if (input.presentation === "tree") return input.treeFileCount;
  if (input.isStatusLoading || input.statusErrorMessage || input.notGit) return 0;
  if (input.isDiffLoading || input.diffErrorMessage) return 0;
  return input.diffFileCount;
}

/** Sits above a list that still has files; an emptied list says the same in its empty state. */
function HiddenTestFilesHint({
  hiddenCount,
  shownCount,
  onShow,
}: {
  hiddenCount: number;
  shownCount: number;
  onShow: () => void;
}) {
  const { t } = useTranslation();
  if (hiddenCount === 0 || shownCount === 0) return null;
  return (
    <View style={styles.hiddenTestFilesHint} testID="changes-hidden-test-files-hint">
      <Text style={styles.hiddenTestFilesHintText} numberOfLines={1}>
        {t("workspace.git.diff.testFilesHidden", { count: hiddenCount })}
      </Text>
      <Button variant="ghost" size="sm" testID="changes-show-test-files" onPress={onShow}>
        {t("workspace.git.diff.showTestFiles")}
      </Button>
    </View>
  );
}

function computePrErrorMessage(
  githubFeaturesEnabled: boolean,
  prPayloadError: { message?: string } | null | undefined,
): string | null {
  if (!githubFeaturesEnabled) return null;
  return prPayloadError?.message ?? null;
}

// The precise setup step a workspace needs before its forge features work, or
// null when nothing is actionable (authenticated, or no forge remote at all).
type ForgeSetupAction = "install_cli" | "sign_in" | null;

// Drive the onboarding callout from the forge's auth state so the message names
// the exact next step (install the CLI vs sign in) for whichever forge backs the
// workspace — GitHub included. GitLab additionally requires the host to advertise
// GitLab support, matching the rest of the GitLab UI.
function computeForgeSetupAction(input: {
  forge: Forge;
  forgeProvidersSupported: boolean;
  authState: ForgeAuthState | undefined;
}): ForgeSetupAction {
  // A daemon without pluggable forge support can't operate any non-GitHub forge,
  // so don't offer a setup action for one it can't drive.
  if (input.forge !== "github" && !input.forgeProvidersSupported) {
    return null;
  }
  switch (input.authState) {
    case "cli_missing":
      return "install_cli";
    case "unauthenticated":
      return "sign_in";
    case "authenticated":
    case "no_remote":
    case "error":
      return null;
    default:
      return null;
  }
}

function parseForgeHost(url: string | null | undefined): string | null {
  return url ? (parseGitRemoteLocation(url)?.host ?? null) : null;
}

function buildForgeSetupMessage(input: {
  action: ForgeSetupAction;
  forge: Forge;
  host: string | null;
  t: TFunction;
}): string | null {
  if (!input.action) {
    return null;
  }
  const { brandLabel, signInCli } = getForgePresentation(input.forge);
  // A forge with no known CLI (an unknown/third-party forge rendered neutrally)
  // has no install/sign-in command to interpolate — show neutral guidance
  // rather than the GitLab-specific callout or a null command.
  if (signInCli === null) {
    return input.t("workspace.git.forgeSetup.generic", { brand: brandLabel });
  }
  if (input.action === "install_cli") {
    return input.t("workspace.git.forgeSetup.installCli", { cli: signInCli, brand: brandLabel });
  }
  const command = buildForgeSignInCommand(input.forge, input.host);
  return input.t("workspace.git.forgeSetup.signIn", { command, brand: brandLabel });
}

function buildToggleButtonStyle(
  selected: boolean,
  baseStyles?: StyleProp<ViewStyle> | StyleProp<ViewStyle>[],
  isMobile = false,
): PressableStyleFn {
  return (state) => [baseStyles, paneContentToolbarIconButtonStyle(state, selected, isMobile)];
}

interface JumpToFileVisibility {
  isCompact: boolean;
  presentation: ChangesPresentation;
  hasChanges: boolean;
  isDiffLoading: boolean;
}

/**
 * The room the floating Jump to file action needs over the diff, and zero where
 * it is not offered. Compact users never see the tree rail, so the diff is their
 * only view of what changed; the tree and diff presentations are already halves
 * of a desktop split.
 */
function jumpToFileClearance(visibility: JumpToFileVisibility): number {
  if (!visibility.isCompact || visibility.presentation !== "combined") return 0;
  if (!visibility.hasChanges || visibility.isDiffLoading) return 0;
  return JUMP_TO_FILE_CLEARANCE;
}

function ChangesTreeRail({
  shown,
  children,
  files,
  mode,
  onSelectFile,
  treeWidth,
  onTreeWidthChange,
  collapsedFolderPaths,
  onCollapsedFolderPathsChange,
}: {
  shown: boolean;
  children: ReactElement;
  files: DiffFileHeader[];
  mode: WorkingDiffMode;
  onSelectFile: (path: string) => void;
  treeWidth?: number;
  onTreeWidthChange: (width: number) => void;
  collapsedFolderPaths: string[];
  onCollapsedFolderPathsChange: (paths: string[]) => void;
}) {
  if (!shown) return children;
  return (
    <TreeRail testID="changes-tree-rail" width={treeWidth ?? 220} onWidthChange={onTreeWidthChange}>
      {children}
      <ChangedFilesTree
        files={files}
        mode={mode}
        onSelectFile={onSelectFile}
        collapsedFolderPaths={collapsedFolderPaths}
        onCollapsedFolderPathsChange={onCollapsedFolderPathsChange}
      />
    </TreeRail>
  );
}

function ChangesBody({
  presentation,
  children,
  desktopTreeVisible,
  isMobile,
  files,
  mode,
  onSelectFile,
  treeWidth,
  onTreeWidthChange,
  collapsedFolderPaths,
  onCollapsedFolderPathsChange,
}: {
  presentation: ChangesPresentation;
  children: ReactElement;
  desktopTreeVisible: boolean;
  isMobile: boolean;
  files: DiffFileHeader[];
  mode: WorkingDiffMode;
  onSelectFile: (path: string) => void;
  treeWidth?: number;
  onTreeWidthChange: (width: number) => void;
  collapsedFolderPaths: string[];
  onCollapsedFolderPathsChange: (paths: string[]) => void;
}) {
  if (presentation === "tree") {
    if (files.length === 0) return children;
    return (
      <ChangedFilesTree
        files={files}
        mode={mode}
        onSelectFile={onSelectFile}
        collapsedFolderPaths={collapsedFolderPaths}
        onCollapsedFolderPathsChange={onCollapsedFolderPathsChange}
      />
    );
  }
  if (presentation === "diff") return children;
  return (
    <ChangesTreeRail
      shown={desktopTreeVisible && !isMobile && files.length > 0}
      files={files}
      mode={mode}
      onSelectFile={onSelectFile}
      treeWidth={treeWidth}
      onTreeWidthChange={onTreeWidthChange}
      collapsedFolderPaths={collapsedFolderPaths}
      onCollapsedFolderPathsChange={onCollapsedFolderPathsChange}
    >
      {children}
    </ChangesTreeRail>
  );
}

function resolveShowChangelistsCallback(
  presentation: ChangesPresentation,
  callback: () => void,
): (() => void) | undefined {
  return presentation === "diff" ? undefined : callback;
}

function ChangesChangelists({
  presentation,
  isUncommittedMode,
  serverId,
  workspaceId,
  changelists,
  collapsed,
  onCollapsedChange,
  onOpenFile,
  onOpenToSide,
  onAddToChat,
  fileActions,
  onRevertPath,
}: {
  presentation: ChangesPresentation;
  isUncommittedMode: boolean;
  serverId: string;
  workspaceId?: string | null;
  changelists: ReturnType<typeof useChangesChangelists>;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  fileActions: ReturnType<typeof useWorkspaceFileActions>;
  onRevertPath?: (path: string, oldPath?: string) => void;
}) {
  if (
    presentation === "diff" ||
    !isUncommittedMode ||
    !changelists.supported ||
    !changelists.snapshot
  ) {
    return null;
  }
  return (
    <ChangelistsSection
      serverId={serverId}
      workspaceId={workspaceId}
      snapshot={changelists.snapshot}
      defaultScope={changelists.defaultScope}
      onDefaultScopeChange={changelists.setDefaultScope}
      hiddenByListId={changelists.hiddenByListId}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      onSelectFile={onOpenFile}
      onOpenFile={onOpenFile}
      onOpenToSide={onOpenToSide}
      onAddToChat={onAddToChat}
      onCopyPath={fileActions.copyPath}
      onCopyRelativePath={fileActions.copyRelativePath}
      onReveal={fileActions.revealTargetName ? fileActions.revealInFileManager : undefined}
      revealTargetName={fileActions.revealTargetName ?? undefined}
      onDownload={fileActions.download}
      onRevert={onRevertPath}
      onDropPathToList={changelists.onDropPathToList}
      onChangePathScope={changelists.onChangePathScope}
      onRemovePath={changelists.onRemovePath}
      onCreateList={changelists.onCreateList}
      onRenameList={changelists.onRenameList}
      onDeleteList={changelists.onDeleteList}
      onCreateListAndAdd={changelists.onCreateListAndAdd}
    />
  );
}

function ChangesCommits({
  presentation,
  serverId,
  cwd,
  collapsed,
  onCommitPress,
  onCollapsedChange,
}: {
  presentation: ChangesPresentation;
  serverId: string;
  cwd: string;
  collapsed: boolean;
  onCommitPress: (sha: string) => void;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  if (presentation === "diff") return null;
  return (
    <CommitsSection
      serverId={serverId}
      cwd={cwd}
      onCommitPress={onCommitPress}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
    />
  );
}

function useDiffTabNavigation({
  serverId,
  workspaceId,
  cwd,
  isMobile,
  pullRequestOpenLocation,
}: {
  serverId: string;
  workspaceId?: string | null;
  cwd: string;
  isMobile: boolean;
  pullRequestOpenLocation: PullRequestOpenLocation;
}) {
  const openTab = useWorkspaceLayoutStore((state) => state.openTab);
  const openWorkspaceTab = useCallback(
    (workspaceKey: string, target: WorkspaceTabTarget, placement?: WorkspaceTabPlacement) =>
      openTab({ workspaceKey, target, intent: "reveal", placement }),
    [openTab],
  );
  const persistenceKey = useMemo(
    () => buildWorkspaceTabPersistenceKey({ serverId, workspaceId: workspaceId ?? cwd }),
    [cwd, serverId, workspaceId],
  );
  const openDiff = useCallback(() => {
    if (!persistenceKey || isMobile) {
      return;
    }
    openWorkspaceTab(persistenceKey, { kind: "working_diff" }, FOCUSED_PANE_PLACEMENT);
  }, [isMobile, openWorkspaceTab, persistenceKey]);
  const openCommit = useCallback(
    (sha: string) => {
      if (persistenceKey) {
        openWorkspaceTab(persistenceKey, { kind: "commit_diff", sha }, FOCUSED_PANE_PLACEMENT);
      }
    },
    [openWorkspaceTab, persistenceKey],
  );
  const openPullRequest = useCallback(() => {
    if (!persistenceKey) return;
    openWorkspacePullRequest({
      isCompact: isMobile,
      workspaceKey: persistenceKey,
      destination: pullRequestOpenLocation,
    });
  }, [isMobile, persistenceKey, pullRequestOpenLocation]);
  return {
    openDiff,
    openCommit,
    openPullRequest,
  };
}

function resolveSurfaceActive(panelActive: boolean, enabled: boolean | undefined): boolean {
  return panelActive && enabled !== false;
}

function useDiffDocumentFocusState(input: {
  focusPath?: string;
  focusRequestId?: number;
  presentation: ChangesPresentation;
  onSelectDiffFile?: (path: string) => void;
}) {
  const { focusPath, focusRequestId, presentation, onSelectDiffFile } = input;
  const [localFocusRequest, setLocalFocusRequest] = useState<{
    path: string;
    revision: number;
  } | null>(null);
  const [consumedFocusKey, setConsumedFocusKey] = useState<string | null>(null);
  const externalFocusRequest = useMemo(
    () => (focusPath ? { path: focusPath, revision: focusRequestId ?? 0 } : null),
    [focusPath, focusRequestId],
  );
  const documentFocusRequest =
    localFocusRequest &&
    (!externalFocusRequest || localFocusRequest.revision >= externalFocusRequest.revision)
      ? localFocusRequest
      : externalFocusRequest;
  const pendingFocusRequest =
    documentFocusRequest &&
    `${documentFocusRequest.revision}:${documentFocusRequest.path}` !== consumedFocusKey
      ? documentFocusRequest
      : null;
  const handleSelectTreeFile = useCallback(
    (path: string) => {
      if (presentation === "tree" && onSelectDiffFile) {
        onSelectDiffFile(path);
        return;
      }
      setLocalFocusRequest((current) => ({
        path,
        revision: Math.max(Date.now(), (current?.revision ?? 0) + 1),
      }));
    },
    [onSelectDiffFile, presentation],
  );
  return {
    pendingFocusRequest,
    handleSelectTreeFile,
    onFocusConsumed: setConsumedFocusKey,
  };
}

function useChangesWorkingMode({
  serverId,
  workspaceId,
  cwd,
  status,
  reviewActions,
  pendingFocusRequest,
  onFocusConsumed,
  onOpenFile,
  onOpenToSide,
  onAddToChat,
  changelistMenu,
  onRevertPath,
}: {
  serverId: string;
  workspaceId?: string | null;
  cwd: string;
  status: CheckoutStatusPayload | null;
  reviewActions: ReturnType<typeof useWorkingDiff>["reviewActions"];
  pendingFocusRequest: { path: string; revision: number } | null;
  onFocusConsumed: (key: string) => void;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  changelistMenu: ReturnType<typeof useChangesChangelists>["menuController"];
  // The changelist-aware revert from ChangesSurface: it spares files a changelist hides.
  onRevertPath?: (path: string, oldPath?: string) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const client = useSessionStore((state) => state.sessions[serverId]?.client);
  // COMPAT(fsEntryDuplicate): added in v0.3.0, remove gate after 2027-02-09.
  const fsEntryDuplicateEnabled = useSessionStore(
    (state) => state.sessions[serverId]?.serverInfo?.features?.fsEntryDuplicate === true,
  );
  const worktreeScope = useMemo(
    () => resolveWorktreeScope({ cwd, checkoutStatus: status }),
    [cwd, status],
  );
  const changesFileActions = useWorkspaceFileActions({
    serverId,
    workspaceId,
    workspaceRoot: worktreeScope.fileRoot,
  });
  const resolveFileTargetPath = useCallback(
    (path: string) =>
      resolveWorktreeDiffFilePaths({ diffPath: path, ...worktreeScope }).workspaceTarget,
    [worktreeScope],
  );
  const handleOpenFile = useCallback(
    (path: string) => onOpenFile?.(resolveFileTargetPath(path)),
    [onOpenFile, resolveFileTargetPath],
  );
  const handleAddToChat = useCallback(
    (path: string) => onAddToChat?.(resolveFileTargetPath(path)),
    [onAddToChat, resolveFileTargetPath],
  );
  const handleCopyRelativePath = useCallback(
    (path: string) =>
      changesFileActions.copyRelativePath(
        resolveWorktreeDiffFilePaths({ diffPath: path, ...worktreeScope }).copyRelativePath,
      ),
    [changesFileActions, worktreeScope],
  );
  const workspaceFileDragScope = useMemo(
    () => (workspaceId ? { serverId, workspaceId, resolvePath: resolveFileTargetPath } : undefined),
    [resolveFileTargetPath, serverId, workspaceId],
  );
  const handleDuplicatePath = useCallback(
    async (path: string) => {
      if (!client) {
        return;
      }
      try {
        const resolved = resolveWorktreeDiffFilePaths({ diffPath: path, ...worktreeScope });
        const payload = await client.duplicateFileEntry({
          cwd: worktreeScope.fileRoot,
          path: resolved.repoRelativePath,
        });
        if (!payload.success) {
          toast.error(payload.error ?? t("workspace.fileExplorer.errors.duplicateFailed"));
        }
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [client, t, toast, worktreeScope],
  );
  return useMemo(
    () => ({
      kind: "working" as const,
      reviewActions,
      focusPath: pendingFocusRequest?.path,
      focusRequestId: pendingFocusRequest?.revision,
      onFocusConsumed,
      workspaceFileDragScope,
      onOpenFile: onOpenFile ? handleOpenFile : undefined,
      onOpenToSide,
      onAddToChat: onAddToChat ? handleAddToChat : undefined,
      onCopyPath: changesFileActions.copyPath,
      onCopyRelativePath: handleCopyRelativePath,
      onReveal: changesFileActions.revealTargetName
        ? changesFileActions.revealInFileManager
        : undefined,
      revealTargetName: changesFileActions.revealTargetName ?? undefined,
      onDownload: changesFileActions.download,
      onDuplicate: fsEntryDuplicateEnabled ? handleDuplicatePath : undefined,
      changelistMenu,
      onRevert: onRevertPath,
    }),
    [
      reviewActions,
      pendingFocusRequest?.path,
      pendingFocusRequest?.revision,
      onFocusConsumed,
      workspaceFileDragScope,
      onOpenFile,
      handleOpenFile,
      onOpenToSide,
      onAddToChat,
      handleAddToChat,
      changesFileActions,
      handleCopyRelativePath,
      handleDuplicatePath,
      fsEntryDuplicateEnabled,
      changelistMenu,
      onRevertPath,
    ],
  );
}

export function ChangesSurface({
  serverId,
  workspaceId,
  cwd,
  enabled,
  presentation = "combined",
  focusPath,
  focusRequestId,
  onOpenFile,
  onOpenToSide,
  onSelectDiffFile,
  onAddToChat,
  state: changesState,
  onStateChange,
}: ChangesSurfaceProps) {
  const { settings: appSettings } = useAppSettings();
  const { preferences, updatePreferences } = useChangesPreferences();
  const isActive = resolveSurfaceActive(useRetainedPanelActive(), enabled);
  const { t } = useTranslation();
  const isMobile = useIsCompactFormFactor();
  const canUseSplitLayout = isWeb && !isMobile;
  const instanceState = changesState ?? defaultChangesState;
  const updateState = onStateChange ?? noopStateChange;
  const { wrapLines, toggleWrapLines: handleToggleWrapLines } = useChangesWrapLines();
  const desktopTreeVisible = instanceState.treeVisible;
  const effectiveLayout = resolveDiffLayout(preferences.layout, canUseSplitLayout);
  const collapsedFilePaths = instanceState.collapsedFilePaths;
  const updateCollapsedFilePaths = useCallback(
    (paths: string[]) => updateState({ ...instanceState, collapsedFilePaths: paths }),
    [instanceState, updateState],
  );
  const updateCollapsedFolderPaths = useCallback(
    (paths: string[]) => updateState({ ...instanceState, collapsedFolderPaths: paths }),
    [instanceState, updateState],
  );
  const collapseState = useMemo(
    () => ({ paths: collapsedFilePaths, onChange: updateCollapsedFilePaths }),
    [collapsedFilePaths, updateCollapsedFilePaths],
  );

  const handleToggleHideWhitespace = useCallback(() => {
    void updatePreferences({ hideWhitespace: !preferences.hideWhitespace });
  }, [preferences.hideWhitespace, updatePreferences]);

  const handleToggleInlineDiff = useCallback(() => {
    void updatePreferences({ inlineDiff: !preferences.inlineDiff });
  }, [preferences.inlineDiff, updatePreferences]);

  const handleToggleLayout = useCallback(() => {
    const layout = preferences.layout === "unified" ? "split" : "unified";
    void updatePreferences({ layout });
  }, [preferences.layout, updatePreferences]);
  const codeFontSize = appSettings.codeFontSize;

  const toast = useToast();
  // Changelist rows keep the workspace-root file actions they had before the working-tree hook.
  const fileActions = useWorkspaceFileActions({ serverId, workspaceId, workspaceRoot: cwd });
  const {
    openDiff: handleOpenDiff,
    openCommit: handleCommitPress,
    openPullRequest: handleOpenPullRequest,
  } = useDiffTabNavigation({
    serverId,
    workspaceId,
    cwd,
    isMobile,
    pullRequestOpenLocation: appSettings.pullRequestOpenLocation,
  });
  const refreshSupported = useSessionStore(
    (s) => s.sessions[serverId]?.serverInfo?.features?.checkoutRefresh === true,
  );
  const runRefresh = useCheckoutGitActionsStore((s) => s.refresh);
  const isRefreshing =
    useCheckoutGitActionsStore((s) => s.getStatus({ serverId, cwd, actionId: "refresh" })) ===
    "pending";

  const handleRefresh = useCallback(() => {
    if (isRefreshing) {
      return;
    }
    void runRefresh({ serverId, cwd }).catch((error) => {
      toast.error(error instanceof Error ? error.message : t("workspace.git.diff.failedRefresh"));
    });
  }, [cwd, isRefreshing, runRefresh, serverId, t, toast]);

  const {
    status,
    isStatusLoading,
    isGit,
    notGit,
    statusErrorMessage,
    baseRef,
    currentBranchName,
    comparison,
    compare,
    diffMode,
    revisionsSupported,
    turnsSupported,
    noTurnYet,
    selectComparison: handleSelectComparison,
    selectUncommitted: handleSelectUncommitted,
    selectBase: handleSelectBase,
    files: diffFiles,
    treeFiles: allTreeFiles,
    diffPayloadError,
    diffTooLarge,
    isDiffLoading,
    reviewActions,
    reviewAttachment,
    reviewFeedback,
  } = useWorkingDiff({
    presentation,
    serverId,
    workspaceId: workspaceId ?? undefined,
    cwd,
    ignoreWhitespace: preferences.hideWhitespace,
    enabled: isActive,
  });
  const handleShowChangelists = useCallback(() => {
    updateState({ ...instanceState, changelistsCollapsed: false, treeVisible: true });
  }, [instanceState, updateState]);
  const changelists = useChangesChangelists({
    serverId,
    cwd,
    branch: currentBranchName,
    enabled: isGit && isActive,
    isUncommittedMode: diffMode === "uncommitted",
    diffFiles,
    treeFiles: allTreeFiles,
    onShowChangelists: resolveShowChangelistsCallback(presentation, handleShowChangelists),
  });
  const hideTestFiles = preferences.hideTestFiles;
  const files = useMemo(
    () => withoutTestFiles({ files: changelists.unhiddenDiffFiles, hideTestFiles }).files,
    [changelists.unhiddenDiffFiles, hideTestFiles],
  );
  const visibleTree = useMemo(
    () => withoutTestFiles({ files: changelists.unhiddenTreeFiles, hideTestFiles }),
    [changelists.unhiddenTreeFiles, hideTestFiles],
  );
  const treeFiles = visibleTree.files;
  const hiddenTestFileCount = visibleTree.hiddenCount;
  const handleToggleHideTestFiles = useCallback(() => {
    void updatePreferences({ hideTestFiles: !hideTestFiles });
  }, [hideTestFiles, updatePreferences]);
  usePublishWorkingDiffAttachment({
    serverId,
    workspaceId: workspaceId ?? undefined,
    cwd,
    attachment: reviewAttachment,
    enabled: true,
  });
  const {
    status: pullRequestStatus,
    githubFeaturesEnabled,
    forge,
    authState,
    payloadError: prPayloadError,
  } = useCheckoutPrStatusQuery({
    serverId,
    cwd,
    enabled: isGit,
  });
  const forgeProvidersSupported = useSessionStore(
    (s) => s.sessions[serverId]?.serverInfo?.features?.forgeProviders === true,
  );
  const forgeSetupAction = computeForgeSetupAction({
    forge,
    forgeProvidersSupported,
    authState,
  });
  const forgeSetupMessage = useMemo(
    () =>
      buildForgeSetupMessage({
        action: forgeSetupAction,
        forge,
        host: parseForgeHost(status?.remoteUrl),
        t,
      }),
    [forgeSetupAction, forge, status?.remoteUrl, t],
  );
  const handleToggleDesktopTree = useCallback(() => {
    updateState({ ...instanceState, treeVisible: !desktopTreeVisible });
  }, [desktopTreeVisible, instanceState, updateState]);
  const handleCommitsCollapsedChange = useCallback(
    (commitsCollapsed: boolean) => updateState({ ...instanceState, commitsCollapsed }),
    [instanceState, updateState],
  );
  const changelistsCollapsed = instanceState.changelistsCollapsed ?? true;
  const handleChangelistsCollapsedChange = useCallback(
    (nextCollapsed: boolean) =>
      updateState({ ...instanceState, changelistsCollapsed: nextCollapsed }),
    [instanceState, updateState],
  );
  const handleChangesTreeWidth = useCallback(
    (treeWidth: number) => updateState({ ...instanceState, treeWidth }),
    [instanceState, updateState],
  );
  const sharedDisplayPreferences = useMemo(
    () => ({
      layout: effectiveLayout,
      wrapLines,
      codeFontSize,
      monoFontFamily: appSettings.monoFontFamily,
    }),
    [appSettings.monoFontFamily, codeFontSize, effectiveLayout, wrapLines],
  );
  const onRevertPath = useDiscardChangesAction({
    serverId,
    cwd,
    diffMode,
    visibleTreeFiles: changelists.unhiddenTreeFiles,
    hasHiddenChangelistFiles: changelists.hasHiddenFiles,
  });
  const { pendingFocusRequest, handleSelectTreeFile, onFocusConsumed } = useDiffDocumentFocusState({
    focusPath,
    focusRequestId,
    presentation,
    onSelectDiffFile,
  });
  const diffScrollStateRef = useDiffScrollStateRef(
    `${serverId}:${cwd}:${diffMode}:${checkoutDiffCompareRefKey(compare)}:${preferences.hideWhitespace}`,
  );
  const workingMode = useChangesWorkingMode({
    serverId,
    workspaceId,
    cwd,
    status,
    reviewActions,
    pendingFocusRequest,
    onFocusConsumed,
    onOpenFile,
    onOpenToSide,
    onAddToChat,
    changelistMenu: changelists.menuController,
    onRevertPath,
  });

  const { bottom: bottomInset } = useSafeAreaInsets();
  const hasChanges = files.length > 0;
  const jumpToFileInset = jumpToFileClearance({
    isCompact: isMobile,
    presentation,
    hasChanges,
    isDiffLoading,
  });
  const showJumpToFile = jumpToFileInset > 0;
  const selectedDiffStat = useMemo(
    () => computeSelectedDiffStat(files, isDiffLoading),
    [files, isDiffLoading],
  );
  const allFilesCollapsed =
    hasChanges && files.every((file) => collapsedFilePaths.includes(file.path));
  const handleCollapseAllFiles = useCallback(
    () => updateCollapsedFilePaths(files.map((file) => file.path)),
    [files, updateCollapsedFilePaths],
  );
  const handleExpandAllFiles = useCallback(
    () => updateCollapsedFilePaths([]),
    [updateCollapsedFilePaths],
  );
  // The folders the tree draws: single-child chains share one row, so they fold as one.
  const allFolderPaths = useMemo(
    () => collectDirPaths(compressSingleChildChains(buildDiffTree(files))),
    [files],
  );
  const folderFoldAll = useMemo<ChangesToolbarFoldAll | null>(
    () =>
      allFolderPaths.length > 0
        ? {
            onCollapseAll: () => updateCollapsedFolderPaths(allFolderPaths),
            onExpandAll: () => updateCollapsedFolderPaths([]),
          }
        : null,
    [allFolderPaths, updateCollapsedFolderPaths],
  );
  const diffErrorMessage = diffPayloadError?.message ?? null;
  const prErrorMessage = computePrErrorMessage(githubFeaturesEnabled, prPayloadError);
  const baseRefLabel = useMemo(
    () => computeBaseRefLabel(baseRef, t("workspace.git.diff.base")),
    [baseRef, t],
  );
  const { gitActions, branchLabel } = useGitActions({
    serverId,
    workspaceId,
    cwd,
    icons: GIT_ACTION_ICONS,
  });
  const committedDiffDescription = useMemo(
    () => computeCommittedDiffDescription(branchLabel, baseRefLabel),
    [baseRefLabel, branchLabel],
  );
  const changesEmptyAction = computeChangesEmptyAction({
    hideWhitespace: preferences.hideWhitespace,
    diffMode,
    status,
    seeUncommittedLabel: t("workspace.git.diff.seeUncommittedChanges"),
    seeCommittedLabel: t("workspace.git.diff.seeCommittedChanges"),
    selectUncommitted: handleSelectUncommitted,
    selectBase: handleSelectBase,
  });
  const testFilesHiddenLabel = t("workspace.git.diff.testFilesHidden", {
    count: hiddenTestFileCount,
  });
  const { emptyMessage, emptyAction } = resolveChangesEmptyState({
    hiddenTestFileCount,
    testFilesHiddenLabel,
    showTestFilesLabel: t("workspace.git.diff.showTestFiles"),
    noChangesLabel: noTurnYet ? t("workspace.git.diff.turns.empty") : t("diffViewer.empty"),
    onShowTestFiles: handleToggleHideTestFiles,
    changesEmptyAction,
  });
  const shownCount = shownFileCount({
    presentation,
    isStatusLoading,
    statusErrorMessage,
    notGit,
    isDiffLoading,
    diffErrorMessage,
    diffFileCount: files.length,
    treeFileCount: treeFiles.length,
  });

  const diffContent: ReactElement = (
    <View style={styles.diffContainer}>
      <DiffBodyContent
        active={isActive}
        isStatusLoading={isStatusLoading}
        statusErrorMessage={statusErrorMessage}
        notGit={notGit}
        isDiffLoading={isDiffLoading}
        diffErrorMessage={diffErrorMessage}
        diffTooLarge={diffTooLarge}
        hasChanges={hasChanges}
        emptyMessage={emptyMessage}
        emptyAction={emptyAction}
        loadingLabel={t("common.loading")}
        checkingRepositoryLabel={t("workspace.git.diff.checkingRepository")}
        notRepositoryLabel={t("workspace.git.diff.notRepository")}
      >
        <DiffDocument
          files={files}
          scrollStateRef={diffScrollStateRef}
          contentInsetBottom={floatingActionsClearance(
            [jumpToFileInset, reviewFeedback.clearance],
            bottomInset,
          )}
          collapseState={collapseState}
          displayPreferences={sharedDisplayPreferences}
          mode={workingMode}
        />
      </DiffBodyContent>
      <ReviewFeedbackAction
        bottomOffset={jumpToFileInset}
        enabled={isActive}
        hasDiff={presentation !== "tree"}
        model={reviewFeedback.model}
        state={reviewFeedback.state}
        serverId={serverId}
        workspaceId={workspaceId}
      />
    </View>
  );
  const bodyContent = (
    <ChangesBody
      presentation={presentation}
      desktopTreeVisible={desktopTreeVisible}
      isMobile={isMobile}
      files={treeFiles}
      mode={workingMode}
      onSelectFile={handleSelectTreeFile}
      treeWidth={instanceState.treeWidth}
      onTreeWidthChange={handleChangesTreeWidth}
      collapsedFolderPaths={instanceState.collapsedFolderPaths}
      onCollapsedFolderPathsChange={updateCollapsedFolderPaths}
    >
      {diffContent}
    </ChangesBody>
  );
  const pluginChanges = useMemo(
    () => buildPluginChangesMenuTarget({ serverId, workspaceId, cwd, comparison, compare }),
    [compare, comparison, cwd, serverId, workspaceId],
  );
  const toolbarMode = useMemo(
    () =>
      buildChangesToolbarMode({
        presentation,
        compact: isMobile,
        hasChanges,
        canUseSplitLayout,
        refreshSupported,
        isRefreshing,
        layout: preferences.layout,
        hideWhitespace: preferences.hideWhitespace,
        wrapLines,
        treeVisible: desktopTreeVisible,
        onOpenDiff: handleOpenDiff,
        inlineDiff: !isMobile
          ? { value: preferences.inlineDiff, onToggle: handleToggleInlineDiff }
          : null,
        hideTestFiles: { value: hideTestFiles, onToggle: handleToggleHideTestFiles },
        pluginChanges,
        onRefresh: handleRefresh,
        onCollapseAll: handleCollapseAllFiles,
        onExpandAll: handleExpandAllFiles,
        allFilesCollapsed,
        folders: folderFoldAll,
        onToggleLayout: handleToggleLayout,
        onToggleHideWhitespace: handleToggleHideWhitespace,
        onToggleWrapLines: handleToggleWrapLines,
        onToggleTree: handleToggleDesktopTree,
      }),
    [
      allFilesCollapsed,
      canUseSplitLayout,
      desktopTreeVisible,
      folderFoldAll,
      handleCollapseAllFiles,
      handleExpandAllFiles,
      handleOpenDiff,
      handleToggleInlineDiff,
      handleToggleHideTestFiles,
      handleRefresh,
      handleToggleDesktopTree,
      handleToggleHideWhitespace,
      handleToggleLayout,
      handleToggleWrapLines,
      hasChanges,
      hideTestFiles,
      preferences.hideWhitespace,
      preferences.inlineDiff,
      preferences.layout,
      isMobile,
      isRefreshing,
      pluginChanges,
      presentation,
      refreshSupported,
      wrapLines,
    ],
  );
  const changesHeaderModel = useMemo(
    () =>
      buildChangesHeaderModel({
        baseRef: baseRef ?? null,
        hasRemote: status?.isGit === true && status.hasRemote,
        isWorktree: isManagedWorktree(status),
        branchName: currentBranchName,
        committedDescription: committedDiffDescription,
        compact: isMobile,
        comparison,
        cwd,
        gitActions,
        mode: toolbarMode,
        onOpenPullRequest: handleOpenPullRequest,
        onSelectComparison: handleSelectComparison,
        revisionsSupported,
        turnsSupported,
        pullRequest: selectPrHintFromStatus(pullRequestStatus, forge),
        selectedDiffStat,
        changelistsWarning: changelists.warning,
        serverId,
        workspaceId,
      }),
    [
      baseRef,
      status,
      changelists.warning,
      committedDiffDescription,
      currentBranchName,
      comparison,
      cwd,
      gitActions,
      handleOpenPullRequest,
      handleSelectComparison,
      isMobile,
      revisionsSupported,
      turnsSupported,
      forge,
      pullRequestStatus,
      selectedDiffStat,
      serverId,
      toolbarMode,
      workspaceId,
    ],
  );

  // Without separator lines the list fades under the bars above it and above Commits below it.
  const diffContainer = useMemo(() => {
    const edges: SeparatorFadeProps["edges"] = presentation === "diff" ? "top" : "both";
    if (appSettings.separatorLines) return { style: styles.diffContainer, edges };
    const fade = edges === "top" ? hiddenSeparatorStyles.fadeTop : hiddenSeparatorStyles.fadeBoth;
    return { style: [styles.diffContainer, fade], edges };
  }, [appSettings.separatorLines, presentation]);

  return (
    <View
      {...{
        onContextMenu: (event: { preventDefault?: () => void }) => event.preventDefault?.(),
      }}
      style={styles.container}
    >
      {isGit ? (
        <ChangesHeader
          compact={isMobile}
          repository={changesHeaderModel.repository}
          comparison={changesHeaderModel.comparison}
          sidebarSurface={presentation === "tree"}
        />
      ) : null}

      {forgeSetupMessage ? (
        <View style={styles.forgeSetupCallout} testID="forge-setup-callout">
          <Text style={styles.forgeSetupCalloutText}>{forgeSetupMessage}</Text>
        </View>
      ) : null}

      {prErrorMessage ? <Text style={styles.actionErrorText}>{prErrorMessage}</Text> : null}

      <HiddenTestFilesHint
        hiddenCount={hiddenTestFileCount}
        shownCount={shownCount}
        onShow={handleToggleHideTestFiles}
      />

      <View style={diffContainer.style}>
        <SeparatorFade edges={diffContainer.edges}>{bodyContent}</SeparatorFade>
        {showJumpToFile ? (
          <JumpToFile files={files} mode={workingMode} onSelectFile={handleSelectTreeFile} />
        ) : null}
      </View>

      <ReviewCommentSheet
        enabled={isActive}
        editor={reviewActions.sheetEditor}
        reviewActions={reviewActions}
        onChangeBody={reviewActions.onChangeEditorBody}
      />

      <ChangesChangelists
        presentation={presentation}
        isUncommittedMode={diffMode === "uncommitted"}
        serverId={serverId}
        workspaceId={workspaceId}
        changelists={changelists}
        collapsed={changelistsCollapsed}
        onCollapsedChange={handleChangelistsCollapsedChange}
        onOpenFile={onOpenFile}
        onOpenToSide={onOpenToSide}
        onAddToChat={onAddToChat}
        fileActions={fileActions}
        onRevertPath={onRevertPath}
      />

      <ChangesCommits
        presentation={presentation}
        serverId={serverId}
        cwd={cwd}
        onCommitPress={handleCommitPress}
        collapsed={instanceState.commitsCollapsed}
        onCollapsedChange={handleCommitsCollapsedChange}
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    minHeight: 0,
  },
  changesToolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingLeft: theme.spacing[2],
  },
  changesToolbarSidebar: {
    backgroundColor: theme.colors.surfaceSidebar,
  },
  changesToolbarIdentity: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  changesToolbarControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    flexShrink: 0,
  },
  diffStatusIconHidden: {
    opacity: 0,
  },
  actionErrorText: {
    paddingHorizontal: theme.spacing[3],
    paddingBottom: theme.spacing[1],
    fontSize: theme.fontSize.sm,
    color: theme.colors.destructive,
  },
  forgeSetupCallout: {
    marginHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface1,
  },
  forgeSetupCalloutText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  hiddenTestFilesHint: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
    paddingLeft: theme.spacing[3],
    paddingRight: theme.spacing[1],
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  hiddenTestFilesHintText: {
    flexShrink: 1,
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  diffContainer: {
    flex: 1,
    minHeight: 0,
    position: "relative",
  },
  scrollContainer: {
    flex: 1,
    minHeight: 0,
    position: "relative",
  },
  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: theme.spacing[16],
    gap: theme.spacing[4],
  },
  loadingText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.foregroundMuted,
  },
  errorContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: theme.spacing[16],
    paddingHorizontal: theme.spacing[6],
  },
  errorText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.destructive,
    textAlign: "center",
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: theme.spacing[16],
    gap: theme.spacing[2],
  },
  emptyText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.foregroundMuted,
  },
  tooltipText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
  },
}));
