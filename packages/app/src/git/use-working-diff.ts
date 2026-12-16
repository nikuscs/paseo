import { useCallback, useEffect, useMemo } from "react";
import {
  buildWorkspaceAttachmentScopeKey,
  useWorkspaceAttachmentsStore,
} from "@/attachments/workspace-attachments-store";
import {
  buildReviewDraftKey,
  useInlineReviewController,
  useReviewAttachmentSnapshot,
  useReviewFeedback,
} from "@/review";
import { useSessionStore } from "@/stores/session-store";
import { diffEntryHeaders } from "./diff-snapshot";
import { useCheckoutDiffQuery } from "@/git/use-diff-query";
import { useCheckoutStatusQuery } from "@/git/use-status-query";
import { useWorkingDiffComparison } from "@/git/working-diff-comparison";
import type { WorkspaceRef } from "@/workspace/ref";
import {
  DIFF_COMMIT_CHOICES,
  DIFF_TURN_CHOICES,
  isRootCommit,
  resolveWorkingDiffCompare,
  workingDiffReviewTarget,
} from "@/git/working-diff-comparison/compare";
import {
  DEFAULT_WORKING_DIFF_COMPARISON,
  type WorkingDiffComparison,
} from "@/git/working-diff-comparison/state";
import type { CheckoutDiffCompare } from "@/git/diff-compare";
import { useCheckoutCommitsQuery } from "@/git/use-commits-query";
import { useCheckoutTurnsQuery, type CheckoutTurnsQueryResult } from "@/git/use-turns-query";
import type { CheckoutTurn, DiffError, ParsedDiffFile } from "@getpaseo/protocol/messages";

const NO_TURNS: readonly CheckoutTurn[] = [];
const NO_FILES: ParsedDiffFile[] = [];
// Stands in while Last turn has no turn to diff; the diff query stays off meanwhile.
const NO_TURN_COMPARE: CheckoutDiffCompare = { mode: "uncommitted" };

interface UseWorkingDiffOptions {
  workspace: WorkspaceRef;
  cwd: string;
  ignoreWhitespace: boolean;
  enabled: boolean;
  queryScope?: string;
  presentation?: string;
}

export function useWorkingDiff({
  workspace,
  cwd,
  ignoreWhitespace,
  enabled,
  queryScope,
  presentation,
}: UseWorkingDiffOptions) {
  const { serverId, workspaceId } = workspace;
  const {
    status,
    isLoading: isStatusLoading,
    isError: isStatusError,
    error: statusError,
  } = useCheckoutStatusQuery({ serverId, cwd });
  const gitStatus = status && status.isGit ? status : null;
  const isGit = Boolean(gitStatus);
  const notGit = status !== null && !status.isGit && !status.error;
  const statusErrorMessage =
    status?.error?.message ??
    (isStatusError && statusError instanceof Error ? statusError.message : null);
  const modernDiff = useSessionStore(
    (state) => state.sessions[serverId]?.serverInfo?.features?.diffSubscription === true,
  );
  // COMPAT(diffSubscription): added in v0.15.0, remove after 2027-05-06.
  const baseRef = (modernDiff ? gitStatus?.comparisonBaseRef : gitStatus?.baseRef) ?? undefined;
  const currentBranchName =
    gitStatus?.currentBranch && gitStatus.currentBranch !== "HEAD" ? gitStatus.currentBranch : null;

  const { comparison: selectedComparison, selectComparison } = useWorkingDiffComparison({
    serverId,
    workspaceId,
    cwd,
  });
  const active = enabled && isGit;
  const { comparison, compare, turnsSupported, awaitingTurnDiff, noTurnYet } =
    useResolvedWorkingDiffCompare({
      serverId,
      cwd,
      selected: selectedComparison,
      baseRef,
      ignoreWhitespace,
      active,
      isGit,
    });
  const diffMode = comparison.kind;
  const selectUncommitted = useCallback(
    () => selectComparison({ kind: "uncommitted" }),
    [selectComparison],
  );
  const selectBase = useCallback(() => selectComparison({ kind: "base" }), [selectComparison]);
  const reviewTarget = useMemo(() => workingDiffReviewTarget(compare), [compare]);

  const diffQuery = useCheckoutDiffQuery({
    serverId,
    cwd,
    compare,
    enabled: active && awaitingTurnDiff === null,
    queryScope,
  });
  const diff = awaitingTurnDiff ?? diffQuery;
  const {
    files,
    entries,
    payloadError: diffPayloadError,
    diffTooLarge,
    isLoading: isDiffLoading,
  } = diff;
  const treeFiles = useMemo(() => (entries ? diffEntryHeaders(entries) : files), [entries, files]);
  const reviewDraftKey = useMemo(
    () =>
      buildReviewDraftKey({
        serverId,
        workspaceId,
        cwd,
        mode: reviewTarget.mode,
        baseRef: reviewTarget.baseRef,
        ignoreWhitespace,
      }),
    [cwd, ignoreWhitespace, reviewTarget, serverId, workspaceId],
  );
  // COMPAT(reviewCommentRanges): added after v0.20.0, remove gate after 2027-06-07.
  const canCommentOnRange = useSessionStore(
    (state) => state.sessions[serverId]?.serverInfo?.features?.reviewCommentRanges === true,
  );
  const reviewActions = useInlineReviewController({
    reviewDraftKey,
    presentation,
    canCommentOnRange,
  });
  const reviewAttachment = useReviewAttachmentSnapshot({
    key: reviewDraftKey,
    diffFiles: files,
    cwd,
    mode: reviewTarget.mode,
    baseRef: reviewTarget.baseRef,
    rangesSupported: canCommentOnRange,
  });

  const reviewFeedback = useReviewFeedback({
    workspace,
    reviewDraftKey,
    attachment: reviewAttachment,
  });

  return {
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
    // COMPAT(diffSubscription): legacy hosts diff only the working-tree modes.
    revisionsSupported: modernDiff,
    turnsSupported,
    /** Last turn is selected and the workspace has no agent turn yet. */
    noTurnYet,
    selectComparison,
    selectUncommitted,
    selectBase,
    files,
    treeFiles,
    diffPayloadError,
    diffTooLarge,
    isDiffLoading,
    reviewActions,
    reviewAttachment,
    reviewFeedback,
  };
}

type WorkingDiffResult = Pick<
  ReturnType<typeof useCheckoutDiffQuery>,
  "files" | "entries" | "payloadError" | "diffTooLarge" | "isLoading"
>;

interface ResolvedWorkingDiffCompare {
  /** The comparison shown, which falls back from a turn mode the host cannot serve. */
  comparison: WorkingDiffComparison;
  compare: CheckoutDiffCompare;
  turnsSupported: boolean;
  /** Set while Last turn has no turn to diff; it replaces the diff query's result. */
  awaitingTurnDiff: WorkingDiffResult | null;
  noTurnYet: boolean;
}

function useResolvedWorkingDiffCompare(input: {
  serverId: string;
  cwd: string;
  selected: WorkingDiffComparison;
  baseRef: string | undefined;
  ignoreWhitespace: boolean;
  active: boolean;
  isGit: boolean;
}): ResolvedWorkingDiffCompare {
  const { serverId, cwd, selected, baseRef, ignoreWhitespace, active } = input;
  const turns = useCheckoutTurnsQuery({
    serverId,
    cwd,
    limit: DIFF_TURN_CHOICES,
    enabled: active && isTurnMode(selected),
  });
  const turnsSupported = input.isGit && turns.status !== "unsupported";
  const comparison = shownComparison(selected, turnsSupported);
  const headIsRoot = useHeadIsRootCommit({
    serverId,
    cwd,
    enabled: active && comparison.kind === "lastCommit",
  });
  const loadedTurns = turns.status === "loaded" ? turns.turns : NO_TURNS;
  const compare = useMemo(
    () =>
      resolveWorkingDiffCompare({
        comparison,
        baseRef,
        ignoreWhitespace,
        headIsRoot,
        turns: loadedTurns,
      }),
    [baseRef, comparison, headIsRoot, ignoreWhitespace, loadedTurns],
  );
  if (compare) {
    return { comparison, compare, turnsSupported, awaitingTurnDiff: null, noTurnYet: false };
  }
  return {
    comparison,
    compare: NO_TURN_COMPARE,
    turnsSupported,
    awaitingTurnDiff: noTurnDiff(turns),
    noTurnYet: turns.status === "loaded",
  };
}

function isTurnMode(comparison: WorkingDiffComparison): boolean {
  return comparison.kind === "lastTurn" || comparison.kind === "turn";
}

// COMPAT(checkoutTurns): a turn mode picked on a host without turns shows the default instead.
function shownComparison(
  comparison: WorkingDiffComparison,
  turnsSupported: boolean,
): WorkingDiffComparison {
  return isTurnMode(comparison) && !turnsSupported ? DEFAULT_WORKING_DIFF_COMPARISON : comparison;
}

/** Last turn without a turn to show: loading until the list lands, then empty or the list's error. */
function noTurnDiff(turns: CheckoutTurnsQueryResult): WorkingDiffResult {
  const payloadError: DiffError | null =
    turns.status === "error" ? { code: "UNKNOWN", message: turns.error.message } : null;
  return {
    files: NO_FILES,
    entries: null,
    payloadError,
    diffTooLarge: false,
    isLoading: turns.status !== "loaded" && turns.status !== "error",
  };
}

function useHeadIsRootCommit(input: { serverId: string; cwd: string; enabled: boolean }): boolean {
  const commits = useCheckoutCommitsQuery({ ...input, minCommits: DIFF_COMMIT_CHOICES });
  // History lists HEAD first; it loads after the diff starts, so HEAD^ is assumed until then.
  const head = commits.status === "loaded" ? commits.data.commits[0] : undefined;
  return head !== undefined && isRootCommit(head);
}

export function usePublishWorkingDiffAttachment({
  serverId,
  workspaceId,
  cwd,
  attachment,
  enabled,
}: {
  serverId: string;
  workspaceId?: string;
  cwd: string;
  attachment: ReturnType<typeof useWorkingDiff>["reviewAttachment"];
  enabled: boolean;
}) {
  const scopeKey = useMemo(
    () => buildWorkspaceAttachmentScopeKey({ serverId, workspaceId, cwd }),
    [cwd, serverId, workspaceId],
  );
  const setWorkspaceAttachments = useWorkspaceAttachmentsStore(
    (state) => state.setWorkspaceAttachments,
  );
  const clearWorkspaceAttachments = useWorkspaceAttachmentsStore(
    (state) => state.clearWorkspaceAttachments,
  );

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const attachments = attachment ? [attachment] : [];
    setWorkspaceAttachments({ scopeKey, attachments });
    return () => {
      const current = useWorkspaceAttachmentsStore.getState().attachmentsByScope[scopeKey];
      if (current === attachments) {
        clearWorkspaceAttachments({ scopeKey });
      }
    };
  }, [attachment, clearWorkspaceAttachments, enabled, scopeKey, setWorkspaceAttachments]);
}
