import { getWorkspaceStateBucketPriority } from "@getpaseo/protocol/agent-state-bucket";
import type { Agent, WorkspaceDescriptor } from "@/stores/session-store";
import { isWorkspaceRootAgent } from "@/subagents/policies";
import { deriveSidebarStateBucket } from "./sidebar-agent-state";

export interface WorkspaceAgentActivity {
  agentId: string;
  status: WorkspaceDescriptor["status"];
  enteredAt: Date | null;
  activityAt: Date;
}

function reconcileWorkspaceAgentActivity(
  activity: WorkspaceAgentActivity,
  latestActivityAt: Date,
  previous: WorkspaceAgentActivity | undefined,
  hasAttention: boolean,
): WorkspaceAgentActivity {
  // A working agent bumps `updatedAt` on every usage update, so with two of them in one
  // workspace the latest one alternates. Only an attention event is a new entry time; an
  // `updatedAt` bump keeps the time the workspace entered this status.
  const keepsEntry =
    previous?.status === activity.status &&
    (previous.agentId === activity.agentId || !hasAttention);
  const enteredAt = keepsEntry && previous ? previous.enteredAt : activity.enteredAt;
  if (
    previous?.agentId === activity.agentId &&
    previous.status === activity.status &&
    previous.enteredAt === enteredAt &&
    previous.activityAt.getTime() === latestActivityAt.getTime()
  ) {
    return previous;
  }
  return { ...activity, enteredAt, activityAt: latestActivityAt };
}

function workspaceAgentStatus(agent: Agent): Agent["status"] {
  if (agent.turn.phase !== "idle") return "running";
  return agent.status === "running" ? "idle" : agent.status;
}

export function buildWorkspaceAgentActivityIndex(
  agents: ReadonlyMap<string, Agent>,
  previous?: ReadonlyMap<string, WorkspaceAgentActivity>,
): Map<string, WorkspaceAgentActivity> {
  const activityByWorkspaceId = new Map<string, WorkspaceAgentActivity>();
  const latestActivityAtByWorkspaceId = new Map<string, Date>();

  for (const agent of agents.values()) {
    const parentAgent = agent.parentAgentId ? agents.get(agent.parentAgentId) : undefined;
    if (
      agent.archivedAt ||
      agent.background ||
      !agent.workspaceId ||
      !isWorkspaceRootAgent(agent, parentAgent)
    ) {
      continue;
    }

    const latestActivityAt = latestActivityAtByWorkspaceId.get(agent.workspaceId);
    if (!latestActivityAt || agent.lastActivityAt > latestActivityAt) {
      latestActivityAtByWorkspaceId.set(agent.workspaceId, agent.lastActivityAt);
    }

    const enteredAt = agent.attentionTimestamp ?? agent.updatedAt;
    const status = deriveSidebarStateBucket({
      status: workspaceAgentStatus(agent),
      backgroundWork: agent.backgroundWork,
      waitingOn: agent.waitingOn,
      pendingPermissionCount: agent.pendingPermissions.length,
      requiresAttention: agent.requiresAttention,
      attentionReason: agent.attentionReason,
    });
    const current = activityByWorkspaceId.get(agent.workspaceId);
    if (!outranks(status, enteredAt, current)) {
      continue;
    }
    activityByWorkspaceId.set(agent.workspaceId, {
      agentId: agent.id,
      status,
      enteredAt,
      activityAt: agent.lastActivityAt,
    });
  }

  for (const [workspaceId, activity] of activityByWorkspaceId) {
    activityByWorkspaceId.set(
      workspaceId,
      reconcileWorkspaceAgentActivity(
        activity,
        latestActivityAtByWorkspaceId.get(workspaceId) ?? activity.activityAt,
        previous?.get(workspaceId),
        Boolean(agents.get(activity.agentId)?.attentionTimestamp),
      ),
    );
  }

  if (previous && areWorkspaceAgentActivityIndexesIdentical(previous, activityByWorkspaceId)) {
    return previous instanceof Map ? previous : new Map(previous);
  }
  return activityByWorkspaceId;
}

function outranks(
  status: WorkspaceAgentActivity["status"],
  enteredAt: Date,
  current: WorkspaceAgentActivity | undefined,
): boolean {
  if (!current) return true;
  const priorityDifference =
    getWorkspaceStateBucketPriority(status) - getWorkspaceStateBucketPriority(current.status);
  return (
    priorityDifference < 0 ||
    (priorityDifference === 0 && (!current.enteredAt || enteredAt > current.enteredAt))
  );
}

function areWorkspaceAgentActivityIndexesIdentical(
  previous: ReadonlyMap<string, WorkspaceAgentActivity>,
  next: ReadonlyMap<string, WorkspaceAgentActivity>,
): boolean {
  if (previous.size !== next.size) {
    return false;
  }
  for (const [workspaceId, activity] of next) {
    if (previous.get(workspaceId) !== activity) {
      return false;
    }
  }
  return true;
}
