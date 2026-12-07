import { describe, expect, it } from "vitest";
import type { CheckoutCommit, CheckoutTurn } from "@getpaseo/protocol/messages";
import { checkoutDiffCompareRefKey, checkoutDiffSubscriptionEndpoints } from "@/git/diff-compare";
import {
  resolveWorkingDiffCompare,
  selectedDiffCommit,
  selectedDiffTurn,
  workingDiffReviewTarget,
} from "./compare";

const SHA = "a".repeat(40);
const PARENT = "b".repeat(40);

function commit(parentShas: string[] | undefined): CheckoutCommit {
  return {
    sha: SHA,
    shortSha: "aaaaaaa",
    subject: "Fix the thing",
    authorName: "Test User",
    authorDate: "2026-12-01T10:00:00Z",
    isOnRemote: false,
    files: [],
    ...(parentShas ? { parentShas } : {}),
  };
}

const START = "c".repeat(40);
const END = "d".repeat(40);

function turn(overrides: Partial<CheckoutTurn> = {}): CheckoutTurn {
  return {
    agentId: "agent-1",
    turnId: "turn-1",
    agentTitle: "Fix login",
    prompt: "Fix the login flow",
    startedAt: "2026-12-01T10:00:00Z",
    endedAt: "2026-12-01T10:05:00Z",
    startRev: START,
    endRev: END,
    ...overrides,
  };
}

function endpointsFor(input: Parameters<typeof resolveWorkingDiffCompare>[0]) {
  const compare = resolveWorkingDiffCompare(input);
  return compare ? checkoutDiffSubscriptionEndpoints(compare) : null;
}

const defaults = { baseRef: "main", ignoreWhitespace: false, headIsRoot: false, turns: [] };

describe("resolveWorkingDiffCompare", () => {
  it("keeps the working-tree modes on their merge-base subscriptions", () => {
    expect(endpointsFor({ ...defaults, comparison: { kind: "uncommitted" } })).toEqual({
      base: { kind: "rev", rev: "HEAD" },
      head: { kind: "worktree" },
      mergeBase: false,
    });
    expect(endpointsFor({ ...defaults, comparison: { kind: "base" } })).toEqual({
      base: { kind: "rev", rev: "main" },
      head: { kind: "rev", rev: "HEAD" },
      mergeBase: true,
    });
    expect(endpointsFor({ ...defaults, comparison: { kind: "all" } })).toEqual({
      base: { kind: "rev", rev: "main" },
      head: { kind: "worktree" },
      mergeBase: true,
    });
  });

  it("diffs the last commit against its parent, or the empty tree for a root commit", () => {
    expect(endpointsFor({ ...defaults, comparison: { kind: "lastCommit" } })).toEqual({
      base: { kind: "rev", rev: "HEAD^" },
      head: { kind: "rev", rev: "HEAD" },
      mergeBase: false,
    });
    expect(
      endpointsFor({ ...defaults, headIsRoot: true, comparison: { kind: "lastCommit" } }),
    ).toEqual({ base: { kind: "empty" }, head: { kind: "rev", rev: "HEAD" }, mergeBase: false });
  });

  it("diffs a picked commit against its first parent", () => {
    const picked = selectedDiffCommit(commit([PARENT, "c".repeat(40)]));
    expect(endpointsFor({ ...defaults, comparison: { kind: "commit", commit: picked } })).toEqual({
      base: { kind: "rev", rev: PARENT },
      head: { kind: "rev", rev: SHA },
      mergeBase: false,
    });
  });

  it("diffs a picked root commit against the empty tree", () => {
    const picked = selectedDiffCommit(commit([]));
    expect(endpointsFor({ ...defaults, comparison: { kind: "commit", commit: picked } })).toEqual({
      base: { kind: "empty" },
      head: { kind: "rev", rev: SHA },
      mergeBase: false,
    });
  });

  it("names the first parent by revision when the host omits parents", () => {
    expect(selectedDiffCommit(commit(undefined)).parentRev).toBe(`${SHA}^`);
  });

  it("keys and reviews a commit by its range", () => {
    const compare = resolveWorkingDiffCompare({
      ...defaults,
      comparison: { kind: "commit", commit: selectedDiffCommit(commit([])) },
    });
    expect(compare).not.toBeNull();
    if (!compare) return;
    expect(checkoutDiffCompareRefKey(compare)).toBe(`<empty>..${SHA}`);
    expect(workingDiffReviewTarget(compare)).toEqual({ mode: "base", baseRef: `<empty>..${SHA}` });
  });

  it("diffs the last turn from its start to its end checkpoint", () => {
    const older = turn({ turnId: "turn-0", startRev: "e".repeat(40) });
    expect(
      endpointsFor({ ...defaults, turns: [turn(), older], comparison: { kind: "lastTurn" } }),
    ).toEqual({
      base: { kind: "rev", rev: START },
      head: { kind: "rev", rev: END },
      mergeBase: false,
    });
  });

  it("diffs a running turn from its start to the worktree", () => {
    const running = turn({ endedAt: null, endRev: null });
    expect(
      endpointsFor({ ...defaults, turns: [running], comparison: { kind: "lastTurn" } }),
    ).toEqual({ base: { kind: "rev", rev: START }, head: { kind: "worktree" }, mergeBase: false });
    const compare = resolveWorkingDiffCompare({
      ...defaults,
      comparison: { kind: "turn", turn: selectedDiffTurn(running) },
    });
    expect(compare).not.toBeNull();
    if (!compare) return;
    expect(checkoutDiffCompareRefKey(compare)).toBe(`${START}..<worktree>`);
  });

  it("has no last-turn endpoints until the workspace has a turn", () => {
    expect(resolveWorkingDiffCompare({ ...defaults, comparison: { kind: "lastTurn" } })).toBeNull();
  });

  it("follows a picked running turn to its end checkpoint once the list has it", () => {
    const picked = selectedDiffTurn(turn({ endedAt: null, endRev: null }));
    expect(
      endpointsFor({ ...defaults, turns: [turn()], comparison: { kind: "turn", turn: picked } }),
    ).toEqual({
      base: { kind: "rev", rev: START },
      head: { kind: "rev", rev: END },
      mergeBase: false,
    });
  });
});
