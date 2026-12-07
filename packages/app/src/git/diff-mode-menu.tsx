import { useCallback, useMemo, useState, type ReactElement } from "react";
import { Text } from "react-native";
import { withUnistyles } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import ChevronDown from "lucide-react-native/icons/chevron-down";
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
import { DIFF_COMMIT_CHOICES, selectedDiffCommit } from "@/git/working-diff-comparison/compare";
import type { WorkingDiffComparison } from "@/git/working-diff-comparison/state";
import { useTimeAgo } from "@/hooks/use-time-ago";

const ThemedChevronDown = withUnistyles(ChevronDown);

const COMMIT_PAGE_ID = "diffModeCommit";
const NO_PAGES: readonly MenuPageDefinition[] = [];
// Twenty history rows outgrow a laptop screen; the history pages scroll inside this.
const MENU_MAX_HEIGHT = 420;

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
  }
}

interface DiffModeMenuProps {
  serverId: string;
  cwd: string;
  comparison: WorkingDiffComparison;
  committedDescription?: string;
  /** The host diffs arbitrary revisions, which commit choices need. */
  revisionsSupported: boolean;
  testIDPrefix?: string;
  onSelect: (comparison: WorkingDiffComparison) => void;
}

export function DiffModeMenu({
  serverId,
  cwd,
  comparison,
  committedDescription,
  revisionsSupported,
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
  const selectedSha = comparison.kind === "commit" ? comparison.commit.sha : null;
  const pages = useMemo<readonly MenuPageDefinition[]>(() => {
    if (!revisionsSupported) return NO_PAGES;
    return [
      {
        id: COMMIT_PAGE_ID,
        title: t("workspace.git.diff.commitChoice"),
        scrollable: true,
        content: (
          <CommitChoices
            commits={commits}
            selectedSha={selectedSha}
            testIDPrefix={testIDPrefix}
            onSelect={onSelect}
          />
        ),
      },
    ];
  }, [commits, onSelect, revisionsSupported, selectedSha, t, testIDPrefix]);
  const label = diffComparisonLabel(t, comparison);
  const selectAll = useCallback(() => onSelect({ kind: "all" }), [onSelect]);
  const selectUncommitted = useCallback(() => onSelect({ kind: "uncommitted" }), [onSelect]);
  const selectBase = useCallback(() => onSelect({ kind: "base" }), [onSelect]);
  const selectLastCommit = useCallback(() => onSelect({ kind: "lastCommit" }), [onSelect]);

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
          testID={`${testIDPrefix}-mode-all`}
          selected={comparison.kind === "all"}
          onSelect={selectAll}
        >
          {t("workspace.git.diff.all")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          testID={`${testIDPrefix}-mode-uncommitted`}
          selected={comparison.kind === "uncommitted"}
          onSelect={selectUncommitted}
        >
          {t("workspace.git.diff.uncommitted")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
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
              testID={`${testIDPrefix}-mode-last-commit`}
              selected={comparison.kind === "lastCommit"}
              onSelect={selectLastCommit}
            >
              {t("workspace.git.diff.lastCommit")}
            </DropdownMenuItem>
            <DropdownMenuSubTrigger
              id={COMMIT_PAGE_ID}
              value={comparison.kind === "commit" ? comparison.commit.shortSha : undefined}
              testID={`${testIDPrefix}-mode-commit`}
            >
              {t("workspace.git.diff.commitChoice")}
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
    return <CommitChoicesStatus label={t("workspace.git.diff.commits.loadError")} />;
  }
  if (commits.status !== "loaded") {
    return <CommitChoicesStatus label={t("workspace.git.diff.commits.loading")} />;
  }
  const recent = commits.data.commits.slice(0, DIFF_COMMIT_CHOICES);
  if (recent.length === 0) {
    return <CommitChoicesStatus label={t("workspace.git.diff.commits.empty")} />;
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

function CommitChoicesStatus({ label }: { label: string }): ReactElement {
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
