import assert from "node:assert/strict";
import { describe, expect, it, vi } from "vitest";
import {
  buildWorkspaceDesktopTabActions,
  buildWorkspaceTabMenuEntries,
  getCloseButtonTestId,
} from "@/screens/workspace/workspace-tab-menu";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";

function createAgentTab(): WorkspaceTabDescriptor {
  return {
    key: "agent_123",
    tabId: "agent_123",
    kind: "agent",
    target: { kind: "agent", agentId: "agent-123" },
  };
}

describe("buildWorkspaceTabMenuEntries", () => {
  it.each([false, true])(
    "offers pin/unpin and keeps explicit Close available (pinned=%s)",
    (pinned) => {
      const selected: string[] = [];
      const entries = buildWorkspaceTabMenuEntries({
        surface: "desktop",
        tab: { ...createAgentTab(), pinned },
        index: 0,
        tabCount: 1,
        menuTestIDBase: "pin-test",
        onCopyResumeCommand() {},
        onCopyAgentId() {},
        onCopyTerminalId() {},
        onReloadAgent() {},
        onRenameTab() {},
        onCloseTabsBefore() {},
        onCloseTabsAfter() {},
        onCloseOtherTabs() {},
        onCloseEditorTabs() {},
        canCloseEditorTabs: false,
        onTogglePin(tabId) {
          selected.push(`pin:${tabId}`);
        },
        onCloseTab(tabId) {
          selected.push(`close:${tabId}`);
        },
      });
      const toggle = entries.find((entry) => entry.key === "toggle-pin");
      const close = entries.find((entry) => entry.key === "close");
      assert(toggle?.kind === "item" && close?.kind === "item");
      expect(toggle.label).toBe(pinned ? "Unpin tab" : "Pin tab");
      expect(close.disabled).not.toBe(true);
      toggle.onSelect();
      close.onSelect();
      expect(selected).toEqual(["pin:agent_123", "close:agent_123"]);
    },
  );

  it("offers Add to chat after the agent's copy items only when given a chat to add to", () => {
    const build = (onAddToChat?: () => void) =>
      buildWorkspaceTabMenuEntries({
        surface: "desktop",
        tab: createAgentTab(),
        index: 0,
        tabCount: 1,
        menuTestIDBase: "add-test",
        onCopyResumeCommand() {},
        onCopyAgentId() {},
        onCopyTerminalId() {},
        onReloadAgent() {},
        onAddToChat,
        onRenameTab() {},
        onCloseTabsBefore() {},
        onCloseTabsAfter() {},
        onCloseOtherTabs() {},
        onCloseEditorTabs() {},
        canCloseEditorTabs: false,
        onTogglePin() {},
        onCloseTab() {},
      });
    const onAddToChat = vi.fn();
    const keys = build(onAddToChat).map((entry) => entry.key);
    expect(keys.slice(0, 3)).toEqual(["copy-resume-command", "copy-agent-id", "add-to-chat"]);
    const add = build(onAddToChat).find((entry) => entry.key === "add-to-chat");
    assert(add?.kind === "item");
    expect(add.label).toBe("Add to chat");
    add.onSelect();
    expect(onAddToChat).toHaveBeenCalledOnce();
    expect(build().some((entry) => entry.key === "add-to-chat")).toBe(false);
  });

  it("uses desktop tab ordering labels for desktop menus", () => {
    const onCopyResumeCommand = vi.fn();
    const onCopyAgentId = vi.fn();
    const onReloadAgent = vi.fn();
    const onRenameTab = vi.fn();
    const onCloseTab = vi.fn();
    const onCloseTabsBefore = vi.fn();
    const onCloseTabsAfter = vi.fn();
    const onCloseOtherTabs = vi.fn();
    const onCloseEditorTabs = vi.fn();

    const entries = buildWorkspaceTabMenuEntries({
      surface: "desktop",
      tab: createAgentTab(),
      index: 1,
      tabCount: 3,
      menuTestIDBase: "workspace-tab-context-agent_123",
      onCopyResumeCommand,
      onCopyAgentId,
      onTogglePin: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent,
      onRenameTab,
      onCloseTab,
      onCloseTabsBefore,
      onCloseTabsAfter,
      onCloseOtherTabs,
      onCloseEditorTabs,
      canCloseEditorTabs: true,
    });

    expect(entries.filter((entry) => entry.kind === "item").map((entry) => entry.label)).toEqual([
      "Copy resume command",
      "Copy agent id",
      "Rename",
      "Pin tab",
      "Close to the left",
      "Close to the right",
      "Close other tabs",
      "Close editor tabs",
      "Reload agent",
      "Close",
    ]);

    const closeEditorTabsEntry = entries.find(
      (entry) => entry.kind === "item" && entry.key === "close-editor-tabs",
    );
    assert(closeEditorTabsEntry?.kind === "item", "Close editor tabs entry missing");
    expect(closeEditorTabsEntry.disabled).toBe(false);
    closeEditorTabsEntry.onSelect();
    expect(onCloseEditorTabs).toHaveBeenCalledTimes(1);
  });

  it("disables close editor tabs when the workspace has no editor tabs", () => {
    const entries = buildWorkspaceTabMenuEntries({
      surface: "desktop",
      tab: createAgentTab(),
      index: 0,
      tabCount: 1,
      menuTestIDBase: "workspace-tab-context-agent_123",
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab: vi.fn(),
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: false,
      onTogglePin: vi.fn(),
    });

    expect(entries).toContainEqual(
      expect.objectContaining({
        kind: "item",
        key: "close-editor-tabs",
        disabled: true,
      }),
    );
  });

  it("uses stacked ordering labels for mobile menus", () => {
    const entries = buildWorkspaceTabMenuEntries({
      surface: "mobile",
      onTogglePin: vi.fn(),
      tab: createAgentTab(),
      index: 1,
      tabCount: 3,
      menuTestIDBase: "workspace-tab-menu-agent_123",
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab: vi.fn(),
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    });

    expect(entries.filter((entry) => entry.kind === "item").map((entry) => entry.label)).toEqual([
      "Copy resume command",
      "Copy agent id",
      "Rename",
      "Pin tab",
      "Close tabs above",
      "Close tabs below",
      "Close other tabs",
      "Close editor tabs",
      "Reload agent",
      "Close",
    ]);
  });

  it("omits agent copy actions and rename for draft tabs", () => {
    const entries = buildWorkspaceTabMenuEntries({
      surface: "mobile",
      tab: {
        key: "draft_123",
        tabId: "draft_123",
        kind: "draft",
        target: { kind: "draft", draftId: "draft_123" },
      },
      index: 0,
      tabCount: 1,
      menuTestIDBase: "workspace-tab-menu-draft_123",
      onTogglePin: vi.fn(),
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab: vi.fn(),
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    });

    expect(entries.some((entry) => entry.kind === "item" && entry.label === "Copy agent id")).toBe(
      false,
    );
    expect(entries.some((entry) => entry.kind === "item" && entry.label === "Reload agent")).toBe(
      false,
    );
    expect(entries.some((entry) => entry.kind === "item" && entry.label === "Rename")).toBe(false);
    expect(entries.some((entry) => entry.kind === "separator")).toBe(false);
  });

  it("adds reload tooltip copy for agent tabs", () => {
    const entries = buildWorkspaceTabMenuEntries({
      onTogglePin: vi.fn(),
      surface: "desktop",
      tab: createAgentTab(),
      index: 0,
      tabCount: 1,
      menuTestIDBase: "workspace-tab-context-agent_123",
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab: vi.fn(),
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    });

    expect(entries).toContainEqual(
      expect.objectContaining({
        kind: "item",
        key: "reload-agent",
        tooltip: "Reload agent to update skills, MCPs or login status.",
      }),
    );
  });

  it("invokes onRenameTab when the rename entry is selected for agent tabs", () => {
    const onRenameTab = vi.fn();
    const tab = createAgentTab();
    const entries = buildWorkspaceTabMenuEntries({
      surface: "desktop",
      onTogglePin: vi.fn(),
      tab,
      index: 0,
      tabCount: 1,
      menuTestIDBase: "workspace-tab-context-agent_123",
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab,
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    });

    const renameEntry = entries.find((entry) => entry.kind === "item" && entry.label === "Rename");
    if (!renameEntry || renameEntry.kind !== "item") {
      throw new Error("Rename entry missing");
    }
    renameEntry.onSelect();

    expect(onRenameTab).toHaveBeenCalledWith(tab);
  });

  it("includes copy id and rename for terminal tabs", () => {
    const onRenameTab = vi.fn();
    const onCopyTerminalId = vi.fn();
    const terminalTab: WorkspaceTabDescriptor = {
      key: "terminal_abc",
      tabId: "terminal_abc",
      kind: "terminal",
      target: { kind: "terminal", terminalId: "terminal-abc" },
    };
    const entries = buildWorkspaceTabMenuEntries({
      surface: "desktop",
      tab: terminalTab,
      index: 0,
      tabCount: 1,
      menuTestIDBase: "workspace-tab-context-terminal_abc",
      onTogglePin: vi.fn(),
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId,
      onReloadAgent: vi.fn(),
      onRenameTab,
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    });

    const labels = entries.filter((entry) => entry.kind === "item").map((entry) => entry.label);
    expect(labels[0]).toBe("Copy terminal id");
    expect(labels[1]).toBe("Rename");
    expect(labels).not.toContain("Copy resume command");
    expect(labels).not.toContain("Copy agent id");
    expect(labels).not.toContain("Copy file path");
    expect(labels).not.toContain("Reload agent");

    const copyTerminalIdEntry = entries.find(
      (entry) => entry.kind === "item" && entry.key === "copy-terminal-id",
    );
    if (!copyTerminalIdEntry || copyTerminalIdEntry.kind !== "item") {
      throw new Error("Copy terminal id entry missing");
    }
    copyTerminalIdEntry.onSelect();
    expect(onCopyTerminalId).toHaveBeenCalledWith("terminal-abc");

    const renameEntry = entries.find((entry) => entry.kind === "item" && entry.label === "Rename");
    if (!renameEntry || renameEntry.kind !== "item") {
      throw new Error("Rename entry missing");
    }
    renameEntry.onSelect();
    expect(onRenameTab).toHaveBeenCalledWith(terminalTab);
  });

  it("puts a file tab's file actions and Open with ahead of the close actions", () => {
    const entries = buildWorkspaceTabMenuEntries({
      surface: "desktop",
      tab: {
        key: "file_abc",
        tabId: "file_abc",
        kind: "file",
        target: { kind: "file", path: "/some/path.ts", lineStart: 1, lineEnd: 10 },
      },
      index: 0,
      tabCount: 1,
      menuTestIDBase: "workspace-tab-context-file_abc",
      onTogglePin: vi.fn(),
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab: vi.fn(),
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    });

    expect(entries.map((entry) => entry.key)).toEqual([
      "file-actions",
      "file-panel-open-with",
      "file-separator",
      "toggle-pin",
      "close-before",
      "close-after",
      "close-others",
      "close-editor-tabs",
      "close",
    ]);
  });

  it("uses a Changes close id for the working diff tab", () => {
    const closeButtonTestId = getCloseButtonTestId({
      key: "working_diff_abc",
      tabId: "working_diff_abc",
      kind: "working_diff",
      target: { kind: "working_diff", focusPath: "src/example.ts", focusRequestId: 1 },
    });

    expect(closeButtonTestId).toMatch(/^workspace-working-diff-close-/);
  });

  it("offers no file actions on the working diff tab", () => {
    const actions = buildWorkspaceDesktopTabActions({
      onTogglePin: vi.fn(),
      tab: {
        key: "working_diff_abc",
        tabId: "working_diff_abc",
        kind: "working_diff",
        target: {
          kind: "working_diff",
          focusPath: "src/example.ts",
          focusRequestId: 1,
        },
      },
      index: 0,
      tabCount: 1,
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab: vi.fn(),
      onCloseTab: vi.fn(),
      onCloseTabsToLeft: vi.fn(),
      onCloseTabsToRight: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    });

    expect(actions.menuEntries).not.toContainEqual(
      expect.objectContaining({ kind: "file-actions" }),
    );
  });

  it("uses the same rename entry shape for agent and terminal tabs", () => {
    const terminalTab: WorkspaceTabDescriptor = {
      key: "terminal_abc",
      tabId: "terminal_abc",
      kind: "terminal",
      target: { kind: "terminal", terminalId: "terminal-abc" },
    };
    const menuTestIDBase = "workspace-tab-context";
    const sharedInput = {
      surface: "desktop" as const,
      onTogglePin: vi.fn(),
      index: 0,
      tabCount: 1,
      menuTestIDBase,
      onCopyResumeCommand: vi.fn(),
      onCopyAgentId: vi.fn(),
      onCopyTerminalId: vi.fn(),
      onReloadAgent: vi.fn(),
      onRenameTab: vi.fn(),
      onCloseTab: vi.fn(),
      onCloseTabsBefore: vi.fn(),
      onCloseTabsAfter: vi.fn(),
      onCloseOtherTabs: vi.fn(),
      onCloseEditorTabs: vi.fn(),
      canCloseEditorTabs: true,
    };

    const agentEntries = buildWorkspaceTabMenuEntries({ ...sharedInput, tab: createAgentTab() });
    const terminalEntries = buildWorkspaceTabMenuEntries({ ...sharedInput, tab: terminalTab });

    const agentRename = agentEntries.find(
      (entry) => entry.kind === "item" && entry.key === "rename",
    );
    const terminalRename = terminalEntries.find(
      (entry) => entry.kind === "item" && entry.key === "rename",
    );
    if (!agentRename || agentRename.kind !== "item") throw new Error("Agent rename missing");
    if (!terminalRename || terminalRename.kind !== "item")
      throw new Error("Terminal rename missing");

    expect({
      key: agentRename.key,
      label: agentRename.label,
      icon: agentRename.icon,
      testID: agentRename.testID,
    }).toEqual({
      key: terminalRename.key,
      label: terminalRename.label,
      icon: terminalRename.icon,
      testID: terminalRename.testID,
    });

    const agentSeparator = agentEntries
      .slice(agentEntries.indexOf(agentRename) + 1)
      .find((entry) => entry.kind === "separator");
    const terminalSeparator = terminalEntries
      .slice(terminalEntries.indexOf(terminalRename) + 1)
      .find((entry) => entry.kind === "separator");
    expect(agentSeparator?.key).toBe("rename-separator");
    expect(terminalSeparator?.key).toBe("rename-separator");
  });
});
