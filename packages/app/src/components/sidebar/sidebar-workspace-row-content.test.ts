import { describe, expect, test, vi } from "vitest";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import { resolveTrailingActionVisibility } from "./sidebar-workspace-row-content";

// Both pull React Native sources that node cannot parse; the resolver needs neither.
vi.mock("@/components/workspace-hover-card", () => ({ WorkspaceHoverCard: () => null }));
vi.mock("@/components/sidebar/workspace-meta-row", () => ({ WorkspaceMetaRow: () => null }));

type ResolveInput = Parameters<typeof resolveTrailingActionVisibility>[0];

const workspace: SidebarWorkspaceEntry = {
  workspaceKey: "host:one",
  serverId: "host",
  workspaceId: "one",
  projectViewKey: "project",
  projectName: "Project",
  projectRootPath: "/repo",
  workspaceDirectory: "/repo/one",
  workspaceDirectoryLabel: "one",
  projectKind: "git",
  workspaceKind: "worktree",
  name: "one",
  title: null,
  pinnedAt: null,
  labels: [],
  currentBranch: "main",
  statusBucket: "done",
  statusEnteredAt: new Date("2026-01-01T00:00:00Z"),
  waitingOn: 0,
  heartbeatCount: 0,
  createdAt: null,
  lastUserMessageAt: null,
  archivingAt: null,
  diffStat: { additions: 3, deletions: 1 },
  prHint: null,
  archiveHasUncommittedChanges: null,
  archiveUnpushedCommitCount: null,
  scripts: [],
  hasRunningScripts: false,
};

function resolve(overrides: Partial<ResolveInput>) {
  return resolveTrailingActionVisibility({
    workspace,
    trailing: "diff",
    hasArchiveAction: true,
    isHovered: false,
    isTouchPlatform: false,
    showShortcut: false,
    ...overrides,
  });
}

describe("resolveTrailingActionVisibility", () => {
  test("touch shows the trailing content and the kebab side by side", () => {
    for (const trailing of ["diff", "timestamp"] as const) {
      expect(resolve({ trailing, isTouchPlatform: true })).toMatchObject({
        trailingPresentation: "visible",
        showKebab: true,
        showScrim: false,
        showArchiveButton: false,
        inlineActions: true,
        reserveSlotWidth: true,
      });
    }
  });

  test("touch with trailing none keeps only the kebab", () => {
    expect(resolve({ trailing: "none", isTouchPlatform: true })).toMatchObject({
      trailingPresentation: "absent",
      showKebab: true,
      inlineActions: true,
      reserveSlotWidth: true,
    });
  });

  test("touch keeps the content beside the archiving spinner", () => {
    expect(resolve({ isTouchPlatform: true, showArchiveIndicator: true })).toMatchObject({
      trailingPresentation: "hidden",
      showArchivingSpinner: true,
      showScrim: false,
      inlineActions: true,
    });
  });

  test("touch selection mode shows the content without actions", () => {
    expect(resolve({ isTouchPlatform: true, isSelectionMode: true })).toMatchObject({
      trailingPresentation: "visible",
      showKebab: false,
      inlineActions: false,
    });
  });

  test("pointer overlays the kebab on hover over a scrim", () => {
    expect(resolve({})).toMatchObject({
      trailingPresentation: "visible",
      showKebab: false,
      showScrim: false,
      inlineActions: false,
    });
    expect(resolve({ isHovered: true })).toMatchObject({
      trailingPresentation: "visible",
      showKebab: true,
      showArchiveButton: false,
      showScrim: true,
      inlineActions: false,
      reserveSlotWidth: true,
    });
  });
});
