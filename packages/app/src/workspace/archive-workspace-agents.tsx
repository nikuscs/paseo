import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "@/contexts/toast-api-context";
import { archiveAgent } from "@/hooks/use-archive-agent";
import { useSessionStore, type Agent } from "@/stores/session-store";
import { WorkspaceArchivedToast } from "@/workspace/archive-undo";

type ArchivableAgent = Pick<Agent, "id" | "workspaceId" | "archivedAt" | "background">;

/**
 * The agents "Archive all agents" acts on: every open agent the workspace shows. Background
 * agents are left alone; they are hidden from the user and report to whoever started them.
 */
function isArchivableIn(agent: ArchivableAgent, workspaceId: string): boolean {
  return agent.workspaceId === workspaceId && !agent.archivedAt && !agent.background;
}

export function selectWorkspaceAgentIdsToArchive(
  agents: Iterable<ArchivableAgent>,
  workspaceId: string,
): string[] {
  const ids: string[] = [];
  for (const agent of agents) if (isArchivableIn(agent, workspaceId)) ids.push(agent.id);
  return ids;
}

/** Whether the workspace has anything to archive; stops at the first open agent. */
export function useHasArchivableWorkspaceAgents(
  serverId: string | undefined,
  workspaceId: string | undefined,
): boolean {
  return useSessionStore((state) => {
    if (!serverId || !workspaceId) return false;
    for (const agent of state.sessions[serverId]?.agents.values() ?? []) {
      if (isArchivableIn(agent, workspaceId)) return true;
    }
    return false;
  });
}

/**
 * Archives one agent at a time and returns the ones that archived. Each archive rolls its own
 * optimistic update back on failure; running them together would let one rollback undo another.
 */
export async function archiveAgentsInOrder(
  agentIds: readonly string[],
  archive: (agentId: string) => Promise<void>,
): Promise<string[]> {
  const archived: string[] = [];
  for (const agentId of agentIds) {
    try {
      await archive(agentId);
      archived.push(agentId);
    } catch (error) {
      console.error("[ArchiveWorkspaceAgents] failed to archive an agent", error);
    }
  }
  return archived;
}

export interface ArchiveWorkspaceAgentsTarget {
  serverId: string;
  workspaceId: string;
}

/**
 * Archives every open agent in the workspace, which settles it, and offers Undo in a toast instead
 * of asking first. Resolves to whether anything was archived, so a swiped row can spring back
 * when nothing was.
 */
export function useArchiveWorkspaceAgents(): (
  target: ArchiveWorkspaceAgentsTarget,
) => Promise<boolean> {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  return useCallback(
    async ({ serverId, workspaceId }) => {
      const session = useSessionStore.getState().sessions[serverId];
      if (!session) return false;
      const agentIds = selectWorkspaceAgentIdsToArchive(session.agents.values(), workspaceId);
      if (agentIds.length === 0) return false;
      const archivedIds = await archiveAgentsInOrder(agentIds, (agentId) =>
        archiveAgent(queryClient, { serverId, agentId }),
      );
      if (archivedIds.length === 0) {
        toast.error(t("sidebar.workspace.toasts.archiveAgentsFailed"));
        return false;
      }
      showArchivedToast({
        toast,
        t,
        serverId,
        agentIds: archivedIds,
        partial: archivedIds.length < agentIds.length,
      });
      return true;
    },
    [queryClient, t, toast],
  );
}

interface ArchivedToastInput {
  toast: ReturnType<typeof useToast>;
  t: TFunction;
  serverId: string;
  agentIds: string[];
  /** Some agents failed to archive; the toast says so, and Undo restores the ones that did. */
  partial: boolean;
}

function showArchivedToast(input: ArchivedToastInput): void {
  const handle = { dismiss: () => {} };
  const undo = createUndo(input, handle);
  const message = input.partial
    ? input.t("sidebar.workspace.toasts.archiveAgentsFailed")
    : input.t("sidebar.workspace.toasts.agentsArchived", { count: input.agentIds.length });
  handle.dismiss = input.toast.show(
    <WorkspaceArchivedToast message={message} onUndo={undo} showUndoShortcut={false} />,
    {
      layout: "action",
      variant: input.partial ? "error" : "default",
      durationMs: 6000,
      testID: "workspace-agents-archived-toast",
    },
  );
}

/** Undo runs once: a second press while the first restore is in flight does nothing. */
function createUndo(input: ArchivedToastInput, handle: { dismiss: () => void }): () => void {
  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    handle.dismiss();
    void restoreAgents(input);
  };
}

/** Brings the agents back the way an archived agent is reopened anywhere else. */
async function restoreAgents({ toast, t, serverId, agentIds }: ArchivedToastInput): Promise<void> {
  const client = useSessionStore.getState().sessions[serverId]?.client;
  const restored = client
    ? await Promise.allSettled(agentIds.map((agentId) => client.refreshAgent(agentId)))
    : [];
  if (!client || restored.some((result) => result.status === "rejected")) {
    toast.error(t("sidebar.workspace.toasts.undoArchiveFailed"));
  }
}
