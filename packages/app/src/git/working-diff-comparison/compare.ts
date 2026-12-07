import { checkoutDiffCompareRefKey, type CheckoutDiffCompare } from "@/git/diff-compare";
import type { ReviewDraftMode } from "@/review";
import type { CheckoutCommit } from "@getpaseo/protocol/messages";
import type { SelectedDiffCommit, WorkingDiffComparison } from "./state";

/** How many recent commits the Commit… submenu offers. */
export const DIFF_COMMIT_CHOICES = 20;

interface ResolveWorkingDiffCompareInput {
  comparison: WorkingDiffComparison;
  baseRef: string | undefined;
  ignoreWhitespace: boolean;
  /** HEAD has no parent, so the last commit diffs against the empty tree. */
  headIsRoot: boolean;
}

/** The endpoints the Changes tab diffs for the chosen comparison. */
export function resolveWorkingDiffCompare(
  input: ResolveWorkingDiffCompareInput,
): CheckoutDiffCompare {
  const { comparison, ignoreWhitespace } = input;
  switch (comparison.kind) {
    case "all":
    case "uncommitted":
    case "base":
      return { mode: comparison.kind, baseRef: input.baseRef, ignoreWhitespace };
    case "lastCommit":
      return {
        mode: "range",
        base: input.headIsRoot ? { kind: "empty" } : { kind: "rev", rev: "HEAD^" },
        head: { kind: "rev", rev: "HEAD" },
        ignoreWhitespace,
      };
    case "commit": {
      const { parentRev, sha } = comparison.commit;
      return {
        mode: "range",
        base: parentRev === null ? { kind: "empty" } : { kind: "rev", rev: parentRev },
        head: { kind: "rev", rev: sha },
        ignoreWhitespace,
      };
    }
  }
}

export function selectedDiffCommit(commit: CheckoutCommit): SelectedDiffCommit {
  // COMPAT(commitParents): older hosts omit parents; `sha^` names the same first parent.
  const parentRev = commit.parentShas ? (commit.parentShas[0] ?? null) : `${commit.sha}^`;
  return { sha: commit.sha, shortSha: commit.shortSha, subject: commit.subject, parentRev };
}

export function isRootCommit(commit: CheckoutCommit): boolean {
  return commit.parentShas?.length === 0;
}

interface WorkingDiffReviewTarget {
  mode: ReviewDraftMode;
  baseRef: string | undefined;
}

/** Review comments on a commit name its range as the base. */
export function workingDiffReviewTarget(compare: CheckoutDiffCompare): WorkingDiffReviewTarget {
  if (compare.mode === "range") {
    return { mode: "base", baseRef: checkoutDiffCompareRefKey(compare) };
  }
  return { mode: compare.mode, baseRef: compare.baseRef };
}
