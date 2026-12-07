import { describe, expect, it } from "vitest";
import type { CheckoutCommit } from "@getpaseo/protocol/messages";
import { checkoutDiffCompareRefKey, checkoutDiffSubscriptionEndpoints } from "@/git/diff-compare";
import { resolveWorkingDiffCompare, selectedDiffCommit, workingDiffReviewTarget } from "./compare";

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

function endpointsFor(input: Parameters<typeof resolveWorkingDiffCompare>[0]) {
  return checkoutDiffSubscriptionEndpoints(resolveWorkingDiffCompare(input));
}

const defaults = { baseRef: "main", ignoreWhitespace: false, headIsRoot: false };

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
    expect(checkoutDiffCompareRefKey(compare)).toBe(`<empty>..${SHA}`);
    expect(workingDiffReviewTarget(compare)).toEqual({ mode: "base", baseRef: `<empty>..${SHA}` });
  });
});
