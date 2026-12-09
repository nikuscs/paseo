import { i18n } from "@/i18n/i18next";
import { describe, expect, it } from "vitest";
import { canSwipeToSettle } from "@/components/sidebar/sidebar-labels";
import { buildInboxGroups, resolveInboxGroupKey } from "./sidebar-inbox-view-model";
import type { SidebarWorkspaceEntry } from "./sidebar-workspaces-view-model";

function entry(id: string, overrides: Partial<SidebarWorkspaceEntry> = {}): SidebarWorkspaceEntry {
  return {
    workspaceKey: `srv:${id}`,
    serverId: "srv",
    workspaceId: id,
    projectViewKey: "project",
    projectName: "Project",
    projectKind: "git",
    workspaceKind: "worktree",
    name: id,
    workspaceDirectory: "",
    workspaceDirectoryLabel: "",
    title: null,
    currentBranch: null,
    statusBucket: "done",
    statusEnteredAt: null,
    waitingOn: 0,
    heartbeatCount: 0,
    createdAt: null,
    lastUserMessageAt: null,
    archivingAt: null,
    diffStat: null,
    prHint: null,
    archiveHasUncommittedChanges: null,
    archiveUnpushedCommitCount: null,
    scripts: [],
    hasRunningScripts: false,
    hasOpenAgents: true,
    ...overrides,
  };
}

const SORT_KEYS = {
  sort: "lastPrompt" as const,
  labelByKey: new Map<string, string>(),
  manualIndexByKey: new Map<string, number>(),
};

describe("resolveInboxGroupKey", () => {
  it("keeps finished work in Done whether or not it was read", () => {
    expect(resolveInboxGroupKey(entry("unread", { statusBucket: "attention" }))).toBe("done");
    expect(resolveInboxGroupKey(entry("read", { statusBucket: "done" }))).toBe("done");
  });

  it("settles a non-running workspace once all of its open agents are known to be gone", () => {
    expect(resolveInboxGroupKey(entry("empty", { hasOpenAgents: false }))).toBe("settled");
    expect(
      resolveInboxGroupKey(entry("empty-failed", { statusBucket: "failed", hasOpenAgents: false })),
    ).toBe("settled");
    expect(
      resolveInboxGroupKey(
        entry("empty-needs-input", { statusBucket: "needs_input", hasOpenAgents: false }),
      ),
    ).toBe("settled");
    expect(resolveInboxGroupKey(entry("loading", { hasOpenAgents: null }))).toBe("done");
    expect(
      resolveInboxGroupKey(entry("starting", { statusBucket: "running", hasOpenAgents: false })),
    ).toBe("running");
  });

  it("docks waiting with Working, never settles it and never swipes it away", () => {
    const waiting = entry("waiting", { statusBucket: "waiting", hasOpenAgents: false });
    expect(resolveInboxGroupKey(waiting)).toBe("running");
    expect(canSwipeToSettle({ ...waiting, hasOpenAgents: true })).toBe(false);
  });
});

describe("buildInboxGroups", () => {
  it("keeps needs input and failed in the main list, working next to last and settled last", () => {
    const groups = buildInboxGroups(
      [
        entry("working", { statusBucket: "running" }),
        entry("settled", { hasOpenAgents: false }),
        entry("done"),
        entry("failed", { statusBucket: "failed" }),
        entry("asks", { statusBucket: "needs_input" }),
      ],
      SORT_KEYS,
      i18n.t,
    );
    expect(groups.map((group) => group.key)).toEqual(["done", "running", "settled"]);
    expect(groups[0]?.rows.map((row) => row.workspaceId).sort()).toEqual([
      "asks",
      "done",
      "failed",
    ]);
  });

  it("orders rows by last prompt, falling back to creation time", () => {
    const groups = buildInboxGroups(
      [
        entry("old-prompt", { lastUserMessageAt: new Date(1_000), createdAt: new Date(10) }),
        entry("never-prompted", { lastUserMessageAt: null, createdAt: new Date(2_000) }),
        entry("new-prompt", { lastUserMessageAt: new Date(3_000), createdAt: new Date(10) }),
      ],
      SORT_KEYS,
      i18n.t,
    );
    expect(groups[0]?.rows.map((row) => row.workspaceId)).toEqual([
      "new-prompt",
      "never-prompted",
      "old-prompt",
    ]);
  });

  it("orders rows by your own last message, ignoring prompts from agents", () => {
    const groups = buildInboxGroups(
      [
        entry("agent-busy", {
          lastUserMessageAt: new Date(9_000),
          lastOwnMessageAt: new Date(1_000),
        }),
        entry("you-recent", {
          lastUserMessageAt: new Date(2_000),
          lastOwnMessageAt: new Date(2_000),
        }),
      ],
      { ...SORT_KEYS, sort: "ownMessage" },
      i18n.t,
    );
    expect(groups[0]?.rows.map((row) => row.workspaceId)).toEqual(["you-recent", "agent-busy"]);
  });

  it("follows the project-mode order in manual sort", () => {
    const groups = buildInboxGroups(
      [entry("b"), entry("a"), entry("c")],
      {
        ...SORT_KEYS,
        sort: "manual",
        manualIndexByKey: new Map([
          ["srv:c", 0],
          ["srv:a", 1],
          ["srv:b", 2],
        ]),
      },
      i18n.t,
    );
    expect(groups[0]?.rows.map((row) => row.workspaceId)).toEqual(["c", "a", "b"]);
  });
});
