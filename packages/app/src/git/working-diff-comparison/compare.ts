import { checkoutDiffCompareRefKey, type CheckoutDiffCompare } from "@/git/diff-compare";
import type { ReviewDraftMode } from "@/review";
import type { CheckoutCommit, CheckoutTurn } from "@getpaseo/protocol/messages";
import type { SelectedDiffCommit, SelectedDiffTurn, WorkingDiffComparison } from "./state";

/** How many recent commits the Commit… submenu offers. */
export const DIFF_COMMIT_CHOICES = 20;
/** How many recent agent turns the Turn… submenu offers. */
export const DIFF_TURN_CHOICES = 20;

interface ResolveWorkingDiffCompareInput {
  comparison: WorkingDiffComparison;
  baseRef: string | undefined;
  ignoreWhitespace: boolean;
  /** HEAD has no parent, so the last commit diffs against the empty tree. */
  headIsRoot: boolean;
  /** The workspace's agent turns, newest first. */
  turns: readonly CheckoutTurn[];
}

/** The endpoints the Changes tab diffs for the chosen comparison; null while a turn mode has no turn. */
export function resolveWorkingDiffCompare(
  input: ResolveWorkingDiffCompareInput,
): CheckoutDiffCompare | null {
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
    case "lastTurn": {
      const newest = input.turns[0];
      return newest ? turnCompare(selectedDiffTurn(newest), ignoreWhitespace) : null;
    }
    case "turn": {
      // The listed turn is fresher: a turn picked while running gains its end rev when it finishes.
      const { agentId, turnId } = comparison.turn;
      const listed = input.turns.find((turn) => turn.agentId === agentId && turn.turnId === turnId);
      return turnCompare(listed ? selectedDiffTurn(listed) : comparison.turn, ignoreWhitespace);
    }
  }
}

function turnCompare(turn: SelectedDiffTurn, ignoreWhitespace: boolean): CheckoutDiffCompare {
  return {
    mode: "range",
    base: { kind: "rev", rev: turn.startRev },
    head: turn.endRev === null ? { kind: "worktree" } : { kind: "rev", rev: turn.endRev },
    ignoreWhitespace,
  };
}

export function selectedDiffTurn(turn: CheckoutTurn): SelectedDiffTurn {
  return {
    agentId: turn.agentId,
    turnId: turn.turnId,
    agentTitle: turn.agentTitle,
    startRev: turn.startRev,
    endRev: turn.endRev,
  };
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
