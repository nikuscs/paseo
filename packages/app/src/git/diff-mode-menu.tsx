import { useCallback, useMemo, useState, type ReactElement } from "react";
import { Text } from "react-native";
import { withUnistyles } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { Theme } from "@/styles/theme";
import Bot from "lucide-react-native/icons/bot";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import GitCommitHorizontal from "lucide-react-native/icons/git-commit-horizontal";
import GitCompare from "lucide-react-native/icons/git-compare";
import GitMerge from "lucide-react-native/icons/git-merge";
import Layers from "lucide-react-native/icons/layers";
import MessageSquareDiff from "lucide-react-native/icons/message-square-diff";
import Pencil from "lucide-react-native/icons/pencil";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  type MenuPageDefinition,
} from "@/components/ui/dropdown-menu";
import { extraMutedIconColorMapping } from "@/components/ui/icon-button-chrome";
import {
  isToolbarLabelTriggerHighlighted,
  ToolbarLabelTriggerIcon,
  toolbarLabelTriggerTextStyle,
  toolbarLabelTriggerStyle,
} from "@/components/ui/toolbar-label-trigger";
import { useCheckoutCommitsQuery, type ClassifiedCheckoutCommit } from "@/git/use-commits-query";
import { useCheckoutTurnsQuery, type CheckoutTurnsQueryResult } from "@/git/use-turns-query";
import {
  DIFF_COMMIT_CHOICES,
  DIFF_TURN_CHOICES,
  selectedDiffCommit,
  selectedDiffTurn,
} from "@/git/working-diff-comparison/compare";
import type { WorkingDiffComparison } from "@/git/working-diff-comparison/state";
import type { CheckoutTurn } from "@getpaseo/protocol/messages";
import { useTimeAgo } from "@/hooks/use-time-ago";

const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedBot = withUnistyles(Bot);
const ThemedGitCommitHorizontal = withUnistyles(GitCommitHorizontal);
const ThemedGitCompare = withUnistyles(GitCompare);
const ThemedGitMerge = withUnistyles(GitMerge);
const ThemedLayers = withUnistyles(Layers);
const ThemedMessageSquareDiff = withUnistyles(MessageSquareDiff);
const ThemedPencil = withUnistyles(Pencil);

const foregroundMutedIconColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const MODE_ALL_ICON = <ThemedLayers size={14} uniProps={foregroundMutedIconColorMapping} />;
const MODE_UNCOMMITTED_ICON = <ThemedPencil size={14} uniProps={foregroundMutedIconColorMapping} />;
const MODE_COMMITTED_ICON = <ThemedGitMerge size={14} uniProps={foregroundMutedIconColorMapping} />;
const MODE_LAST_COMMIT_ICON = (
  <ThemedGitCommitHorizontal size={14} uniProps={foregroundMutedIconColorMapping} />
);
const MODE_COMMIT_ICON = <ThemedGitCompare size={14} uniProps={foregroundMutedIconColorMapping} />;
const MODE_LAST_TURN_ICON = <ThemedBot size={14} uniProps={foregroundMutedIconColorMapping} />;
const MODE_TURN_ICON = (
  <ThemedMessageSquareDiff size={14} uniProps={foregroundMutedIconColorMapping} />
);

const COMMIT_PAGE_ID = "diffModeCommit";
const TURN_PAGE_ID = "diffModeTurn";
const NO_PAGES: readonly MenuPageDefinition[] = [];
// A full history page outgrows a laptop screen; the history pages scroll inside this.
const MENU_MAX_HEIGHT = 420;
// Without a fixed width the flyout sizes to its content, so a long subject would stretch it.
const HISTORY_PAGE_WIDTH = 300;

export function diffComparisonLabel(t: TFunction, comparison: WorkingDiffComparison): string {
  switch (comparison.kind) {
    case "all":
      return t("workspace.git.diff.all");
    case "uncommitted":
      return t("workspace.git.diff.uncommitted");
    case "base":
      return t("workspace.git.diff.committed");
    case "lastCommit":
      return t("workspace.git.diff.lastCommit");
    case "commit":
      return t("workspace.git.diff.commitLabel", { sha: comparison.commit.shortSha });
    case "lastTurn":
      return t("workspace.git.diff.lastTurn");
    case "turn":
      return t("workspace.git.diff.turnLabel", {
        title: turnAgentTitle(t, comparison.turn.agentTitle),
      });
  }
}

function turnAgentTitle(t: TFunction, agentTitle: string | null): string {
  return agentTitle ?? t("workspace.git.diff.turns.untitledAgent");
}

interface DiffModeMenuProps {
  serverId: string;
  cwd: string;
  comparison: WorkingDiffComparison;
  committedDescription?: string;
  /** The host diffs arbitrary revisions, which commit choices need. */
  revisionsSupported: boolean;
  /** The host lists agent turns and the workspace is a git checkout. */
  turnsSupported: boolean;
  testIDPrefix?: string;
  onSelect: (comparison: WorkingDiffComparison) => void;
}

export function DiffModeMenu({
  serverId,
  cwd,
  comparison,
  committedDescription,
  revisionsSupported,
  turnsSupported,
  testIDPrefix = "changes-diff",
  onSelect,
}: DiffModeMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const commits = useCheckoutCommitsQuery({
    serverId,
    cwd,
    minCommits: DIFF_COMMIT_CHOICES,
    enabled: open && revisionsSupported,
  });
  const turns = useCheckoutTurnsQuery({
    serverId,
    cwd,
    limit: DIFF_TURN_CHOICES,
    enabled: open && turnsSupported,
  });
  const selectedSha = comparison.kind === "commit" ? comparison.commit.sha : null;
  const selectedTurn = comparison.kind === "turn" ? comparison.turn : null;
  const pages = useMemo<readonly MenuPageDefinition[]>(() => {
    const result: MenuPageDefinition[] = [];
    if (revisionsSupported) {
      result.push({
        id: COMMIT_PAGE_ID,
        title: t("workspace.git.diff.commitChoice"),
        scrollable: true,
        width: HISTORY_PAGE_WIDTH,
        content: (
          <CommitChoices
            commits={commits}
            selectedSha={selectedSha}
            testIDPrefix={testIDPrefix}
            onSelect={onSelect}
          />
        ),
      });
    }
    if (turnsSupported) {
      result.push({
        id: TURN_PAGE_ID,
        title: t("workspace.git.diff.turnChoice"),
        scrollable: true,
        width: HISTORY_PAGE_WIDTH,
        content: (
          <TurnChoices
            turns={turns}
            selectedTurnKey={selectedTurn ? turnKey(selectedTurn) : null}
            testIDPrefix={testIDPrefix}
            onSelect={onSelect}
          />
        ),
      });
    }
    return result.length > 0 ? result : NO_PAGES;
  }, [
    commits,
    onSelect,
    revisionsSupported,
    selectedSha,
    selectedTurn,
    t,
    testIDPrefix,
    turns,
    turnsSupported,
  ]);
  const label = diffComparisonLabel(t, comparison);
  const selectAll = useCallback(() => onSelect({ kind: "all" }), [onSelect]);
  const selectUncommitted = useCallback(() => onSelect({ kind: "uncommitted" }), [onSelect]);
  const selectBase = useCallback(() => onSelect({ kind: "base" }), [onSelect]);
  const selectLastCommit = useCallback(() => onSelect({ kind: "lastCommit" }), [onSelect]);
  const selectLastTurn = useCallback(() => onSelect({ kind: "lastTurn" }), [onSelect]);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        testID={`${testIDPrefix}-status-trigger`}
        style={toolbarLabelTriggerStyle}
        accessibilityRole="button"
        accessibilityLabel={t("workspace.git.diff.diffMode")}
      >
        {(state) => {
          const highlighted = isToolbarLabelTriggerHighlighted(state);
          return (
            <>
              <Text style={toolbarLabelTriggerTextStyle(highlighted)} numberOfLines={1}>
                {label}
              </Text>
              <ToolbarLabelTriggerIcon>
                <ThemedChevronDown size={12} uniProps={extraMutedIconColorMapping} />
              </ToolbarLabelTriggerIcon>
            </>
          );
        }}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        width={260}
        maxHeight={MENU_MAX_HEIGHT}
        pages={pages}
        testID={`${testIDPrefix}-status-menu`}
      >
        <DropdownMenuItem
          leading={MODE_ALL_ICON}
          testID={`${testIDPrefix}-mode-all`}
          selected={comparison.kind === "all"}
          onSelect={selectAll}
        >
          {t("workspace.git.diff.all")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          leading={MODE_UNCOMMITTED_ICON}
          testID={`${testIDPrefix}-mode-uncommitted`}
          selected={comparison.kind === "uncommitted"}
          onSelect={selectUncommitted}
        >
          {t("workspace.git.diff.uncommitted")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          leading={MODE_COMMITTED_ICON}
          testID={`${testIDPrefix}-mode-committed`}
          selected={comparison.kind === "base"}
          description={committedDescription}
          onSelect={selectBase}
        >
          {t("workspace.git.diff.committed")}
        </DropdownMenuItem>
        {revisionsSupported ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              leading={MODE_LAST_COMMIT_ICON}
              testID={`${testIDPrefix}-mode-last-commit`}
              selected={comparison.kind === "lastCommit"}
              onSelect={selectLastCommit}
            >
              {t("workspace.git.diff.lastCommit")}
            </DropdownMenuItem>
            <DropdownMenuSubTrigger
              id={COMMIT_PAGE_ID}
              leading={MODE_COMMIT_ICON}
              value={comparison.kind === "commit" ? comparison.commit.shortSha : undefined}
              testID={`${testIDPrefix}-mode-commit`}
            >
              {t("workspace.git.diff.commitChoice")}
            </DropdownMenuSubTrigger>
          </>
        ) : null}
        {turnsSupported ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              leading={MODE_LAST_TURN_ICON}
              testID={`${testIDPrefix}-mode-last-turn`}
              selected={comparison.kind === "lastTurn"}
              onSelect={selectLastTurn}
            >
              {t("workspace.git.diff.lastTurn")}
            </DropdownMenuItem>
            <DropdownMenuSubTrigger
              id={TURN_PAGE_ID}
              leading={MODE_TURN_ICON}
              value={selectedTurn ? turnAgentTitle(t, selectedTurn.agentTitle) : undefined}
              testID={`${testIDPrefix}-mode-turn`}
            >
              {t("workspace.git.diff.turnChoice")}
            </DropdownMenuSubTrigger>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CommitChoices({
  commits,
  selectedSha,
  testIDPrefix,
  onSelect,
}: {
  commits: ReturnType<typeof useCheckoutCommitsQuery>;
  selectedSha: string | null;
  testIDPrefix: string;
  onSelect: (comparison: WorkingDiffComparison) => void;
}): ReactElement {
  const { t } = useTranslation();
  if (commits.status === "error") {
    return <ChoicesStatus label={t("workspace.git.diff.commits.loadError")} />;
  }
  if (commits.status !== "loaded") {
    return <ChoicesStatus label={t("workspace.git.diff.commits.loading")} />;
  }
  const recent = commits.data.commits.slice(0, DIFF_COMMIT_CHOICES);
  if (recent.length === 0) {
    return <ChoicesStatus label={t("workspace.git.diff.commits.empty")} />;
  }
  return (
    <>
      {recent.map((commit) => (
        <CommitChoice
          key={commit.sha}
          commit={commit}
          selected={commit.sha === selectedSha}
          testID={`${testIDPrefix}-commit-${commit.shortSha}`}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}

function ChoicesStatus({ label }: { label: string }): ReactElement {
  return <DropdownMenuItem disabled>{label}</DropdownMenuItem>;
}

function CommitChoice({
  commit,
  selected,
  testID,
  onSelect,
}: {
  commit: ClassifiedCheckoutCommit;
  selected: boolean;
  testID: string;
  onSelect: (comparison: WorkingDiffComparison) => void;
}): ReactElement {
  const age = useTimeAgo(new Date(commit.authorDate));
  const handleSelect = useCallback(
    () => onSelect({ kind: "commit", commit: selectedDiffCommit(commit) }),
    [commit, onSelect],
  );
  return (
    <DropdownMenuItem
      selected={selected}
      description={`${commit.shortSha} · ${age}`}
      onSelect={handleSelect}
      testID={testID}
    >
      {commit.subject}
    </DropdownMenuItem>
  );
}

function turnKey(turn: { agentId: string; turnId: string }): string {
  return `${turn.agentId}:${turn.turnId}`;
}

function TurnChoices({
  turns,
  selectedTurnKey,
  testIDPrefix,
  onSelect,
}: {
  turns: CheckoutTurnsQueryResult;
  selectedTurnKey: string | null;
  testIDPrefix: string;
  onSelect: (comparison: WorkingDiffComparison) => void;
}): ReactElement {
  const { t } = useTranslation();
  if (turns.status === "error") {
    return <ChoicesStatus label={t("workspace.git.diff.turns.loadError")} />;
  }
  if (turns.status !== "loaded") {
    return <ChoicesStatus label={t("workspace.git.diff.turns.loading")} />;
  }
  const recent = turns.turns.slice(0, DIFF_TURN_CHOICES);
  if (recent.length === 0) {
    return <ChoicesStatus label={t("workspace.git.diff.turns.empty")} />;
  }
  return (
    <>
      {recent.map((turn) => (
        <TurnChoice
          key={turnKey(turn)}
          turn={turn}
          selected={turnKey(turn) === selectedTurnKey}
          testID={`${testIDPrefix}-turn-${turn.turnId}`}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}

function TurnChoice({
  turn,
  selected,
  testID,
  onSelect,
}: {
  turn: CheckoutTurn;
  selected: boolean;
  testID: string;
  onSelect: (comparison: WorkingDiffComparison) => void;
}): ReactElement {
  const { t } = useTranslation();
  const age = useTimeAgo(new Date(turn.startedAt));
  const title = turnAgentTitle(t, turn.agentTitle);
  const when = turn.endedAt === null ? t("workspace.git.diff.turns.running") : age;
  const handleSelect = useCallback(
    () => onSelect({ kind: "turn", turn: selectedDiffTurn(turn) }),
    [onSelect, turn],
  );
  return (
    <DropdownMenuItem
      selected={selected}
      description={`${title} · ${when}`}
      onSelect={handleSelect}
      testID={testID}
    >
      {turn.prompt ?? title}
    </DropdownMenuItem>
  );
}
