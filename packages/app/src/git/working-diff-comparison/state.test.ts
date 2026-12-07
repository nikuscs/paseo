import { describe, expect, it } from "vitest";
import {
  resolveWorkingDiffComparisonFromState,
  selectWorkingDiffComparisonInState,
  type WorkingDiffComparison,
  type WorkingDiffComparisonState,
  workingDiffComparisonKey,
} from "./state";

const checkout = { serverId: "server-1", workspaceId: "workspace-1", cwd: "/repo" };

function emptyState(): WorkingDiffComparisonState {
  return { overrides: {} };
}

describe("working diff comparison", () => {
  it("scopes selection to the workspace checkout rather than a panel", () => {
    expect(workingDiffComparisonKey(checkout)).toBe(
      "working-diff:server=server-1:workspace=workspace-1",
    );
    expect(workingDiffComparisonKey({ ...checkout, workspaceId: "workspace-2" })).not.toBe(
      workingDiffComparisonKey(checkout),
    );
    expect(workingDiffComparisonKey({ ...checkout, workspaceId: null, cwd: "/repo/" })).toBe(
      "working-diff:server=server-1:cwd=%2Frepo",
    );
    expect(workingDiffComparisonKey({ ...checkout, workspaceId: null, cwd: "f:\\repo" })).toBe(
      workingDiffComparisonKey({ ...checkout, workspaceId: null, cwd: "F:/repo/" }),
    );
    expect(workingDiffComparisonKey({ ...checkout, workspaceId: null, cwd: "c:\\" })).toBe(
      "working-diff:server=server-1:cwd=C%3A%2F",
    );
  });

  it.each([true, false])("defaults to Uncommitted when checkout dirtiness is %s", (isDirty) => {
    const status = { ...checkout, isDirty };
    expect(resolveWorkingDiffComparisonFromState(emptyState(), status)).toEqual({
      kind: "uncommitted",
    });
  });

  it.each<WorkingDiffComparison>([
    { kind: "all" },
    { kind: "base" },
    { kind: "uncommitted" },
    { kind: "lastCommit" },
    {
      kind: "commit",
      commit: { sha: "a".repeat(40), shortSha: "aaaaaaa", subject: "Fix", parentRev: null },
    },
    { kind: "lastTurn" },
    {
      kind: "turn",
      turn: {
        agentId: "agent-1",
        turnId: "turn-1",
        agentTitle: "Fix login",
        startRev: "c".repeat(40),
        endRev: "d".repeat(40),
      },
    },
    {
      kind: "turn",
      turn: {
        agentId: "agent-1",
        turnId: "turn-2",
        agentTitle: null,
        startRev: "d".repeat(40),
        endRev: null,
      },
    },
  ])("keeps the selected $kind comparison", (comparison) => {
    const selected = selectWorkingDiffComparisonInState(emptyState(), {
      ...checkout,
      comparison,
    });
    expect(resolveWorkingDiffComparisonFromState(selected, checkout)).toEqual(comparison);
    expect(
      resolveWorkingDiffComparisonFromState(selected, { ...checkout, workspaceId: "other" }),
    ).toEqual({ kind: "uncommitted" });
  });
});
