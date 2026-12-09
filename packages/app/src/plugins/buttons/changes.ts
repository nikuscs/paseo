import type {
  PluginChangesBase,
  PluginChangesComparison,
  PluginChangesHead,
  PluginChangesMenuItemContext,
} from "@getpaseo/plugin/client";
import type { DiffEndpoint } from "@getpaseo/protocol/messages";
import { checkoutDiffSubscriptionEndpoints, type CheckoutDiffCompare } from "@/git/diff-compare";
import type { WorkingDiffComparison } from "@/git/working-diff-comparison/state";

export interface PluginChangesMenuTarget {
  /** The host the workspace lives on; only that host's plugins add rows. */
  serverId: string;
  context: PluginChangesMenuItemContext;
}

const RANGE_KINDS: ReadonlySet<WorkingDiffComparison["kind"]> = new Set([
  "lastCommit",
  "commit",
  "lastTurn",
  "turn",
]);

/**
 * What the Changes pane diffs, as the context its plugin menu rows receive. Null when there is no
 * workspace, no resolved endpoints, or `compare` still belongs to another mode (a turn mode waiting
 * for its turn): the rows hide rather than describe a diff the pane isn't showing.
 */
export function buildPluginChangesMenuTarget(input: {
  serverId: string;
  workspaceId: string | null | undefined;
  cwd: string;
  comparison: WorkingDiffComparison;
  compare: CheckoutDiffCompare;
}): PluginChangesMenuTarget | null {
  const workspaceId = input.workspaceId?.trim();
  if (!workspaceId) return null;
  const { comparison, compare } = input;
  const isRange = compare.mode === "range";
  if (isRange !== RANGE_KINDS.has(comparison.kind)) return null;
  if (!isRange && compare.mode !== comparison.kind) return null;
  const endpoints = checkoutDiffSubscriptionEndpoints(compare);
  if (!endpoints) return null;
  const base = pluginBase(endpoints.base);
  const head = pluginHead(endpoints.head);
  if (!base || !head) return null;
  const pluginComparison: PluginChangesComparison = {
    kind: comparison.kind,
    base,
    head,
    mergeBase: endpoints.mergeBase,
  };
  return {
    serverId: input.serverId,
    context: { context: "changes", workspaceId, cwd: input.cwd, comparison: pluginComparison },
  };
}

function pluginBase(endpoint: DiffEndpoint): PluginChangesBase | null {
  if (endpoint.kind === "rev") return { kind: "rev", rev: endpoint.rev };
  return endpoint.kind === "empty" ? { kind: "empty" } : null;
}

function pluginHead(endpoint: DiffEndpoint): PluginChangesHead | null {
  if (endpoint.kind === "rev") return { kind: "rev", rev: endpoint.rev };
  return endpoint.kind === "worktree" ? { kind: "worktree" } : null;
}
