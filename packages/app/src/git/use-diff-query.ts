import { shareCheckoutDiff } from "./diff-sharing";
import { useSessionStore } from "@/stores/session-store";
import { useMemo } from "react";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useReplicaQuery } from "@/data/query";
import { checkoutDiffPushRoute } from "@/data/push-router";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import {
  checkoutDiffComparisonError,
  deriveCheckoutDiffResult,
  type CheckoutDiffSnapshot,
} from "./diff-snapshot";
export { deriveCheckoutDiffResult } from "./diff-snapshot";
import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import { checkoutDiffQueryKey } from "@/git/query-keys";
import { checkoutDiffCompareRefKey, type CheckoutDiffCompare } from "@/git/diff-compare";

interface UseCheckoutDiffQueryOptions {
  serverId: string;
  cwd: string;
  compare: CheckoutDiffCompare;
  enabled?: boolean;
  queryScope?: string;
}

type CheckoutDiffQueryPayload = CheckoutDiffSnapshot;

// Re-export the canonical protocol type so all consumers share one definition.
export type { ParsedDiffFile };
export type DiffHunk = ParsedDiffFile["hunks"][number];
export type DiffLine = DiffHunk["lines"][number];
export type HighlightToken = NonNullable<DiffLine["tokens"]>[number];

function normalizeCheckoutDiffCompare(compare: CheckoutDiffCompare): CheckoutDiffCompare {
  const ignoreWhitespace = compare.ignoreWhitespace === true;
  if (compare.mode === "range") {
    return { ...compare, ignoreWhitespace };
  }
  if (compare.mode === "uncommitted") {
    return { mode: "uncommitted", ignoreWhitespace };
  }
  const trimmedBaseRef = compare.baseRef?.trim();
  return trimmedBaseRef
    ? { mode: compare.mode, baseRef: trimmedBaseRef, ignoreWhitespace }
    : { mode: compare.mode, ignoreWhitespace };
}

export function useCheckoutDiffQuery({
  serverId,
  cwd,
  compare,
  enabled = true,
  queryScope,
}: UseCheckoutDiffQueryOptions) {
  // COMPAT(checkoutDiffAll): added in v0.12.0, remove after 2027-04-21 once host floor includes All changes.
  const allSupported = useSessionStore(
    (state) => state.sessions[serverId]?.serverInfo?.features?.checkoutDiffAll === true,
  );
  const requiresUpdate = compare.mode === "all" && !allSupported;
  const retainedPanelActive = useRetainedPanelActive();
  const queryEnabled = enabled && retainedPanelActive;
  const isConnected = useHostRuntimeIsConnected(serverId);
  const normalizedCompare = useMemo(() => normalizeCheckoutDiffCompare(compare), [compare]);
  const compareMode = normalizedCompare.mode;
  const compareRefKey = checkoutDiffCompareRefKey(normalizedCompare);
  const compareIgnoreWhitespace = normalizedCompare.ignoreWhitespace === true;
  const queryKey = useMemo(() => {
    const comparisonKey = checkoutDiffQueryKey(
      serverId,
      cwd,
      compareMode,
      compareRefKey,
      compareIgnoreWhitespace,
    );
    const normalizedScope = queryScope?.trim();
    return normalizedScope ? [...comparisonKey, "scope", normalizedScope] : comparisonKey;
  }, [serverId, cwd, compareMode, compareRefKey, compareIgnoreWhitespace, queryScope]);
  const subscriptionId = useMemo(() => `checkoutDiff:${JSON.stringify(queryKey)}`, [queryKey]);
  const comparisonError =
    queryEnabled && isConnected ? checkoutDiffComparisonError(normalizedCompare) : null;
  const routeEnabled = Boolean(
    queryEnabled && isConnected && cwd && !requiresUpdate && !comparisonError,
  );

  const query = useReplicaQuery<CheckoutDiffQueryPayload>({
    queryKey,
    structuralSharing: shareCheckoutDiff,
    enabled: routeEnabled,
    pushEvent: "checkout_diff_update",
    meta: checkoutDiffPushRoute({
      enabled: routeEnabled,
      serverId,
      subscriptionId,
      cwd,
      compare: normalizedCompare,
    }),
  });

  const boundaryError =
    requiresUpdate && isConnected
      ? { code: "UNKNOWN" as const, message: "Update the host to view All changes" }
      : comparisonError;
  return deriveCheckoutDiffResult(
    boundaryError
      ? { requestId: "unavailable", cwd, files: [], error: boundaryError }
      : (query.data ?? null),
  );
}
