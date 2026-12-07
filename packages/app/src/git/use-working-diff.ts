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
import {
  DIFF_COMMIT_CHOICES,
  isRootCommit,
  resolveWorkingDiffCompare,
  workingDiffReviewTarget,
} from "@/git/working-diff-comparison/compare";
import { useCheckoutCommitsQuery } from "@/git/use-commits-query";

interface UseWorkingDiffOptions {
  serverId: string;
  workspaceId?: string;
  cwd: string;
  ignoreWhitespace: boolean;
  enabled: boolean;
  queryScope?: string;
  presentation?: string;
}

export function useWorkingDiff({
  serverId,
  workspaceId,
  cwd,
  ignoreWhitespace,
  enabled,
  queryScope,
  presentation,
}: UseWorkingDiffOptions) {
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

  const { comparison, selectComparison } = useWorkingDiffComparison({
    serverId,
    workspaceId,
    cwd,
  });
  const diffMode = comparison.kind;
  const selectUncommitted = useCallback(
    () => selectComparison({ kind: "uncommitted" }),
    [selectComparison],
  );
  const selectBase = useCallback(() => selectComparison({ kind: "base" }), [selectComparison]);
  const headIsRoot = useHeadIsRootCommit({
    serverId,
    cwd,
    enabled: enabled && isGit && comparison.kind === "lastCommit",
  });
  const compare = useMemo(
    () => resolveWorkingDiffCompare({ comparison, baseRef, ignoreWhitespace, headIsRoot }),
    [baseRef, comparison, headIsRoot, ignoreWhitespace],
  );
  const reviewTarget = useMemo(() => workingDiffReviewTarget(compare), [compare]);

  const {
    files,
    entries,
    payloadError: diffPayloadError,
    diffTooLarge,
    isLoading: isDiffLoading,
  } = useCheckoutDiffQuery({
    serverId,
    cwd,
    compare,
    enabled: enabled && isGit,
    queryScope,
  });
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
    serverId,
    workspaceId,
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
