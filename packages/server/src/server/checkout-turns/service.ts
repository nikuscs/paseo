import { access } from "node:fs/promises";
import type pino from "pino";
import type { CheckoutTurn } from "@getpaseo/protocol/messages";
import type { AgentManager, AgentManagerEvent, ManagedAgent } from "../agent/agent-manager.js";
import { getAgentStreamEventTurnId } from "../agent/agent-sdk-types.js";
import {
  captureCheckpoint,
  deleteCheckpointRefs,
  landBranchSwitches,
  removeAllCheckpoints,
  resolveCheckpointRepository,
  type CheckpointRepository,
} from "./capture.js";
import type { CheckoutTurnStore, PrunedTurn } from "./store.js";

const DEFAULT_KEEP_PER_CHECKOUT = 50;
const DEFAULT_LIST_LIMIT = 20;
const PROMPT_SNIPPET_LENGTH = 200;

export interface CheckoutTurns {
  /** Recent turns of the checkout `cwd` belongs to, newest first; empty outside git. */
  list(cwd: string, limit?: number): Promise<CheckoutTurn[]>;
  /** Resolves once every capture queued so far has finished. */
  settled(): Promise<void>;
  /**
   * Deletes every recorded turn with its refs and scratch indexes, repository by repository,
   * while the setting stays off. A repository that fails keeps its rows for the next purge.
   */
  purge(): Promise<void>;
  dispose(): void;
}

export interface TurnAgentSource {
  subscribe: AgentManager["subscribe"];
  getAgent(agentId: string): Pick<ManagedAgent, "cwd" | "internal"> | null;
}

export interface CheckoutTurnsOptions {
  store: CheckoutTurnStore;
  agents: TurnAgentSource;
  resolveTitle(agentId: string): Promise<string | null>;
  /** The host setting; off skips captures and hides recorded turns without deleting them. */
  isEnabled(): boolean;
  logger: pino.Logger;
  keepPerCheckout?: number;
}

interface ActiveTurn {
  turnId: string;
  prompt: string | null;
  startedAt: Date;
  /** Set once the start checkpoint is recorded; null outside git or after a failed capture. */
  start: { repo: CheckpointRepository; commit: string } | null;
}

function refSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "_") || "_";
}

export function checkpointRef(input: {
  agentId: string;
  turnId: string;
  side: "start" | "end";
}): string {
  return `refs/paseo/checkpoints/${refSegment(input.agentId)}/${refSegment(input.turnId)}/${input.side}`;
}

function promptSnippet(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, PROMPT_SNIPPET_LENGTH);
}

/**
 * Records a checkpoint of the agent's worktree when each turn starts and ends, so the Changes tab
 * can show what one turn changed. Captures run in the background, one at a time per agent; a
 * failure is logged and the turn goes unrecorded, never failing the turn itself.
 */
export function createCheckoutTurns(options: CheckoutTurnsOptions): CheckoutTurns {
  const { store, agents, resolveTitle, isEnabled, logger } = options;
  const keep = options.keepPerCheckout ?? DEFAULT_KEEP_PER_CHECKOUT;
  const active = new Map<string, ActiveTurn>();
  const queues = new Map<string, Promise<void>>();

  store.closeRunning(new Date().toISOString());

  function enqueue(agentId: string, task: () => Promise<void>): void {
    const next = (queues.get(agentId) ?? Promise.resolve())
      .then(task)
      .catch((err: unknown) => logger.warn({ err, agentId }, "Turn checkpoint capture failed"));
    queues.set(agentId, next);
    void next.finally(() => {
      if (queues.get(agentId) === next) queues.delete(agentId);
    });
  }

  async function pruneCheckout(repoRoot: string): Promise<void> {
    const pruned = store.prune({ repoRoot, keep });
    const byCommonDir = new Map<string, PrunedTurn[]>();
    for (const turn of pruned) {
      byCommonDir.set(turn.gitCommonDir, [...(byCommonDir.get(turn.gitCommonDir) ?? []), turn]);
    }
    for (const [commonDir, turns] of byCommonDir) {
      const refs = turns.flatMap((turn) => [
        checkpointRef({ ...turn, side: "start" }),
        checkpointRef({ ...turn, side: "end" }),
      ]);
      await deleteCheckpointRefs(commonDir, refs);
    }
  }

  function startTurn(agentId: string, turnId: string, timestamp: string | undefined): void {
    const agent = agents.getAgent(agentId);
    if (!agent || agent.internal || !isEnabled()) return;
    const turn: ActiveTurn = {
      turnId,
      prompt: null,
      startedAt: timestamp ? new Date(timestamp) : new Date(),
      start: null,
    };
    active.set(agentId, turn);
    enqueue(agentId, async () => {
      const repo = await resolveCheckpointRepository(agent.cwd);
      if (!repo) return;
      const ref = checkpointRef({ agentId, turnId, side: "start" });
      const commit = await captureCheckpoint({ repo, scope: agentId, ref });
      store.start({
        agentId,
        turnId,
        repoRoot: repo.root,
        gitCommonDir: repo.commonDir,
        agentTitle: await resolveTitle(agentId),
        prompt: turn.prompt,
        startedAt: turn.startedAt.toISOString(),
        startCommit: commit,
      });
      turn.start = { repo, commit };
      await pruneCheckout(repo.root);
    });
  }

  function endTurn(agentId: string, turnId: string, timestamp: string | undefined): void {
    const turn = active.get(agentId);
    if (turn?.turnId !== turnId) return;
    active.delete(agentId);
    const endedAt = timestamp ?? new Date().toISOString();
    enqueue(agentId, async () => {
      if (!turn.start) return;
      const startRepo = turn.start.repo;
      // Switched off mid-turn: close the turn without capturing its end.
      const repo = isEnabled() ? await resolveCheckpointRepository(startRepo.root) : null;
      const endCommit = repo
        ? await captureCheckpoint({
            repo,
            scope: agentId,
            ref: checkpointRef({ agentId, turnId, side: "end" }),
          })
        : null;
      const landed = repo
        ? await landBranchSwitches({
            repo,
            startCommit: turn.start.commit,
            startHead: startRepo.head,
            startedAt: turn.startedAt,
            ref: checkpointRef({ agentId, turnId, side: "start" }),
          })
        : null;
      store.end({
        agentId,
        turnId,
        agentTitle: await resolveTitle(agentId),
        prompt: turn.prompt,
        endedAt,
        startCommit: landed ?? turn.start.commit,
        endCommit,
      });
    });
  }

  function observe(event: AgentManagerEvent): void {
    if (event.type !== "agent_stream") return;
    const turnId = getAgentStreamEventTurnId(event.event);
    if (!turnId) return;
    switch (event.event.type) {
      case "turn_started":
        startTurn(event.agentId, turnId, event.timestamp);
        return;
      case "turn_completed":
      case "turn_failed":
      case "turn_canceled":
        endTurn(event.agentId, turnId, event.timestamp);
        return;
      case "timeline": {
        const turn = active.get(event.agentId);
        if (event.event.item.type === "user_message" && turn?.turnId === turnId && !turn.prompt) {
          turn.prompt = promptSnippet(event.event.item.text) || null;
        }
        return;
      }
      default:
        return;
    }
  }

  async function settled(): Promise<void> {
    while (queues.size > 0) await Promise.all(queues.values());
  }

  let purging: Promise<void> | null = null;

  function purge(): Promise<void> {
    purging ??= purgeRepositories().finally(() => {
      purging = null;
    });
    return purging;
  }

  async function purgeRepositories(): Promise<void> {
    await settled();
    for (const commonDir of store.listCommonDirs()) {
      if (isEnabled()) return;
      try {
        const exists = await access(commonDir).then(
          () => true,
          () => false,
        );
        // A deleted repository took its refs with it; only the rows remain.
        if (exists) await removeAllCheckpoints(commonDir);
        store.deleteCommonDir(commonDir);
      } catch (err) {
        logger.warn({ err, commonDir }, "Could not delete turn checkpoints");
      }
    }
  }

  const unsubscribe = agents.subscribe(observe, { replayState: false });
  // A purge cut short by a restart finishes here.
  if (!isEnabled()) void purge();

  return {
    async list(cwd, limit = DEFAULT_LIST_LIMIT) {
      const repo = isEnabled() ? await resolveCheckpointRepository(cwd) : null;
      return repo ? store.list({ repoRoot: repo.root, limit }) : [];
    },
    settled,
    purge,
    dispose: unsubscribe,
  };
}
