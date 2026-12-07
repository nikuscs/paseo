/**
 * @vitest-environment jsdom
 */
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useSessionStore,
  type Agent,
  type ProjectDescriptor,
  type WorkspaceDescriptor,
} from "@/stores/session-store";
import { useAgentMentionEntries } from "./use-agent-autocomplete";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  },
}));

const SERVER_ID = "server-1";
const NOW = new Date("2026-04-21T10:00:00.000Z");

const agent: Agent = {
  serverId: SERVER_ID,
  id: "other",
  provider: "codex",
  status: "idle",
  turn: { phase: "idle", cancellationRequestId: null },
  createdAt: NOW,
  updatedAt: NOW,
  lastUserMessageAt: null,
  lastActivityAt: NOW,
  capabilities: {
    supportsStreaming: true,
    supportsSessionPersistence: true,
    supportsDynamicModes: true,
    supportsMcpServers: true,
    supportsReasoningStream: true,
    supportsToolInvocations: true,
  },
  currentModeId: null,
  availableModes: [],
  pendingPermissions: [],
  persistence: null,
  runtimeInfo: undefined,
  lastUsage: undefined,
  lastError: null,
  title: "Other agent",
  cwd: "/repo",
  workspaceId: "/repo",
  model: null,
  thinkingOptionId: undefined,
  requiresAttention: false,
  attentionReason: null,
  attentionTimestamp: null,
  archivedAt: null,
  parentAgentId: null,
  labels: {},
  projectPlacement: null,
};

const workspace: WorkspaceDescriptor = {
  createdAt: null,
  lastUserMessageAt: null,
  id: "/repo",
  projectId: "/repo",
  projectDisplayName: "Repo",
  projectRootPath: "/repo",
  workspaceDirectory: "/repo",
  projectKind: "git",
  workspaceKind: "local_checkout",
  name: "main",
  status: "done",
  archivingAt: null,
  statusEnteredAt: null,
  diffStat: null,
  scripts: [],
};

const project: ProjectDescriptor = {
  projectId: "/repo",
  projectDisplayName: "Repo",
  projectCustomName: null,
  projectRootPath: "/repo",
  projectKind: "git",
};

function entryIds(entries: ReadonlyArray<{ id: string }>): string[] {
  return entries.map((entry) => entry.id);
}

afterEach(() => {
  useSessionStore.getState().clearSession(SERVER_ID);
});

describe("useAgentMentionEntries", () => {
  function openMenu() {
    useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
    return renderHook(() =>
      useAgentMentionEntries({
        enabled: true,
        serverId: SERVER_ID,
        agentId: "me",
        untitledAgentLabel: "Untitled agent",
      }),
    );
  }

  it("fills in each collection as it lands, then holds still while agents keep moving", () => {
    const { result } = openMenu();
    expect(result.current).toEqual([]);

    // Agents land first, workspaces and projects in a later store commit.
    act(() => useSessionStore.getState().setAgents(SERVER_ID, new Map([[agent.id, agent]])));
    expect(entryIds(result.current)).toEqual(["agent:other"]);

    act(() => {
      useSessionStore.getState().setWorkspaces(SERVER_ID, new Map([[workspace.id, workspace]]));
      useSessionStore.getState().setProjects(SERVER_ID, [project]);
    });
    expect(entryIds(result.current)).toEqual(["agent:other", "workspace:/repo", "project:/repo"]);

    const settled = result.current;
    act(() =>
      useSessionStore
        .getState()
        .setAgents(SERVER_ID, new Map([[agent.id, { ...agent, lastActivityAt: new Date() }]])),
    );
    expect(result.current).toBe(settled);
  });
});
