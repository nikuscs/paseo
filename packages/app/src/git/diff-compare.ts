import type { DiffEndpoint } from "@getpaseo/protocol/messages";

export type WorkingTreeDiffMode = "uncommitted" | "base" | "all";
export type RangeDiffBase = Extract<DiffEndpoint, { kind: "rev" | "empty" }>;
export type RangeDiffHead = Extract<DiffEndpoint, { kind: "rev" | "worktree" }>;

export interface WorkingTreeDiffCompare {
  mode: WorkingTreeDiffMode;
  baseRef?: string;
  ignoreWhitespace?: boolean;
}

/** A pair of endpoints, such as one commit against its parent or a turn's start against the worktree. */
export interface RangeDiffCompare {
  mode: "range";
  base: RangeDiffBase;
  head: RangeDiffHead;
  ignoreWhitespace?: boolean;
}

export type CheckoutDiffCompare = WorkingTreeDiffCompare | RangeDiffCompare;

interface DiffSubscriptionEndpoints {
  base: DiffEndpoint;
  head: DiffEndpoint;
  mergeBase: boolean;
}

function endpointKey(endpoint: RangeDiffBase | RangeDiffHead): string {
  return endpoint.kind === "rev" ? endpoint.rev : `<${endpoint.kind}>`;
}

/** The part of the query key that tells comparisons of the same mode apart. */
export function checkoutDiffCompareRefKey(compare: CheckoutDiffCompare): string {
  if (compare.mode === "range") {
    return `${endpointKey(compare.base)}..${endpointKey(compare.head)}`;
  }
  return compare.baseRef ?? "";
}

export function checkoutDiffSubscriptionEndpoints(
  compare: CheckoutDiffCompare,
): DiffSubscriptionEndpoints | null {
  if (compare.mode === "range") {
    return { base: compare.base, head: compare.head, mergeBase: false };
  }
  const revision = compare.mode === "uncommitted" ? "HEAD" : compare.baseRef;
  if (!revision) return null;
  return {
    base: { kind: "rev", rev: revision },
    head: compare.mode === "base" ? { kind: "rev", rev: "HEAD" } : { kind: "worktree" },
    mergeBase: compare.mode !== "uncommitted",
  };
}

export function areCheckoutDiffComparesEqual(
  left: CheckoutDiffCompare,
  right: CheckoutDiffCompare,
): boolean {
  return (
    left.mode === right.mode &&
    checkoutDiffCompareRefKey(left) === checkoutDiffCompareRefKey(right) &&
    left.ignoreWhitespace === right.ignoreWhitespace
  );
}
