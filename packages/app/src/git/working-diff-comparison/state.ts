import { normalizeWorkspacePath } from "@/utils/workspace-identity";

/** A commit picked from history, kept whole so the trigger can name it while history reloads. */
export interface SelectedDiffCommit {
  sha: string;
  shortSha: string;
  subject: string;
  /** The first parent to diff against, or null for a root commit. */
  parentRev: string | null;
}

export type WorkingDiffComparison =
  | { kind: "all" }
  | { kind: "uncommitted" }
  | { kind: "base" }
  | { kind: "lastCommit" }
  | { kind: "commit"; commit: SelectedDiffCommit };

export const DEFAULT_WORKING_DIFF_COMPARISON: WorkingDiffComparison = { kind: "uncommitted" };

export interface WorkingDiffComparisonOverride {
  comparison: WorkingDiffComparison;
}

export interface WorkingDiffComparisonState {
  overrides: Record<string, WorkingDiffComparisonOverride>;
}

export interface WorkingDiffCheckoutIdentity {
  serverId: string;
  workspaceId?: string | null;
  cwd: string;
}

function normalizeCwd(cwd: string): string {
  return normalizeWorkspacePath(cwd) ?? cwd.trim();
}

export function workingDiffComparisonKey(input: WorkingDiffCheckoutIdentity): string {
  const workspaceId = input.workspaceId?.trim();
  const checkout = workspaceId
    ? `workspace=${encodeURIComponent(workspaceId)}`
    : `cwd=${encodeURIComponent(normalizeCwd(input.cwd))}`;
  return `working-diff:server=${encodeURIComponent(input.serverId.trim())}:${checkout}`;
}

export function selectWorkingDiffComparisonInState(
  state: WorkingDiffComparisonState,
  input: WorkingDiffCheckoutIdentity & {
    comparison: WorkingDiffComparison;
  },
): WorkingDiffComparisonState {
  return {
    overrides: {
      ...state.overrides,
      [workingDiffComparisonKey(input)]: {
        comparison: input.comparison,
      },
    },
  };
}

export function resolveWorkingDiffComparisonFromState(
  state: WorkingDiffComparisonState,
  input: WorkingDiffCheckoutIdentity,
): WorkingDiffComparison {
  return (
    state.overrides[workingDiffComparisonKey(input)]?.comparison ?? DEFAULT_WORKING_DIFF_COMPARISON
  );
}
