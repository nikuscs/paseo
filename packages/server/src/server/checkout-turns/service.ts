import type pino from "pino";
import type { CheckoutTurn } from "@getpaseo/protocol/messages";
import type { AgentManager, AgentManagerEvent, ManagedAgent } from "../agent/agent-manager.js";
import { getAgentStreamEventTurnId } from "../agent/agent-sdk-types.js";
import {
  captureCheckpoint,
  checkpointRef,
  deleteCheckpointRefs,
  landBranchSwitches,
  resolveCheckpointRepository,
  type CheckpointRepository,
} from "./capture.js";
import { createCheckpointPruner, type RetentionLimits } from "./prune.js";
import type { CheckoutTurnStore } from "./store.js";

const DEFAULT_LIST_LIMIT = 20;
const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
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
  /** Deletes an archived or deleted agent's turns, refs and scratch indexes. */
  removeAgent(agentId: string): Promise<void>;
  /** The daily sweep; see prune.ts. */
  sweep(): Promise<void>;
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
  /** The host setting; off skips captures and empties the list. */
  isEnabled(): boolean;
  /** False for an agent that was archived or deleted. */
  isAgentActive(agentId: string): Promise<boolean>;
  logger: pino.Logger;
  limits?: Partial<RetentionLimits>;
  now?: () => number;
  /** Injected so tests can make a capture fail. */
  checkpointGit?: CheckpointGit;
}

export interface CheckpointGit {
  captureCheckpoint: typeof captureCheckpoint;
  landBranchSwitches: typeof landBranchSwitches;
}

interface ActiveTurn {
  turnId: string;
  prompt: string | null;
  startedAt: Date;
  /** Set once the start checkpoint is recorded; null outside git or after a failed capture. */
  start: { repo: CheckpointRepository; commit: string } | null;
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
  const checkpointGit = options.checkpointGit ?? { captureCheckpoint, landBranchSwitches };
  const pruner = createCheckpointPruner({
    store,
    isAgentActive: options.isAgentActive,
    logger,
    limits: options.limits,
    now: options.now,
  });
  const active = new Map<string, ActiveTurn>();
  const queues = new Map<string, Promise<void>>();
  // Cleanup runs alone: a sweep between a capture's ref and its row would take the ref for an
  // orphan. Captures queued meanwhile wait for it; it waits for the captures queued before it.
  let cleanup: Promise<void> = Promise.resolve();

  store.closeRunning(new Date().toISOString());

  function enqueue(agentId: string, task: () => Promise<void>): void {
    const cleanupBefore = cleanup;
    const next = (queues.get(agentId) ?? Promise.resolve())
      .then(() => cleanupBefore)
      .then(task)
      .catch((err: unknown) => logger.warn({ err, agentId }, "Turn checkpoint capture failed"));
    queues.set(agentId, next);
    void next.finally(() => {
      if (queues.get(agentId) === next) queues.delete(agentId);
    });
  }

  function runCleanup(job: () => Promise<void>): Promise<void> {
    const capturesBefore = [...queues.values()];
    const cleanupBefore = cleanup;
    const run = Promise.all(capturesBefore)
      .then(() => cleanupBefore)
      .then(job);
    cleanup = run.catch((err: unknown) => logger.warn({ err }, "Turn checkpoint cleanup failed"));
    return cleanup;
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
      const agentTitle = await resolveTitle(agentId);
      const ref = checkpointRef({ agentId, turnId, side: "start" });
      const { commit, skipped } = await checkpointGit.captureCheckpoint({
        repo,
        scope: agentId,
        ref,
      });
      logSkipped({ agentId, turnId, skipped });
      await recordOrDrop({ commonDir: repo.commonDir, refs: [ref] }, () =>
        store.start({
          agentId,
          turnId,
          repoRoot: repo.root,
          gitCommonDir: repo.commonDir,
          agentTitle,
          prompt: turn.prompt,
          startedAt: turn.startedAt.toISOString(),
          startCommit: commit,
        }),
      );
      turn.start = { repo, commit };
    });
    // After the capture, alone: two agents pruning one repository would race on its ref locks.
    void runCleanup(async () => {
      if (turn.start) await pruner.pruneCheckout(turn.start.repo.root);
    });
  }

  function logSkipped(input: { agentId: string; turnId: string; skipped: string[] }): void {
    if (input.skipped.length === 0) return;
    logger.warn(input, "Turn checkpoint left out oversized untracked files");
  }

  /** Records a turn whose refs are written; when the record fails, the refs go too. */
  async function recordOrDrop(
    written: { commonDir: string; refs: string[] },
    record: () => void,
  ): Promise<void> {
    try {
      record();
    } catch (error) {
      await deleteCheckpointRefs(written.commonDir, written.refs).catch((err: unknown) =>
        logger.warn({ err, refs: written.refs }, "Could not delete unrecorded checkpoint refs"),
      );
      throw error;
    }
  }

  /** The end checkpoint, and the start with branch switches folded in; null when either failed. */
  async function captureEnd(input: {
    agentId: string;
    turnId: string;
    turn: ActiveTurn;
    start: NonNullable<ActiveTurn["start"]>;
  }): Promise<{ endCommit: string | null; startCommit: string }> {
    const { agentId, turnId, turn, start } = input;
    const unchanged = { endCommit: null, startCommit: start.commit };
    // Switched off mid-turn: close the turn without capturing its end.
    if (!isEnabled()) return unchanged;
    try {
      const repo = await resolveCheckpointRepository(start.repo.root);
      if (!repo) return unchanged;
      const end = await checkpointGit.captureCheckpoint({
        repo,
        scope: agentId,
        ref: checkpointRef({ agentId, turnId, side: "end" }),
      });
      logSkipped({ agentId, turnId, skipped: end.skipped });
      const landed = await checkpointGit
        .landBranchSwitches({
          repo,
          startCommit: start.commit,
          startHead: start.repo.head,
          startedAt: turn.startedAt,
          ref: checkpointRef({ agentId, turnId, side: "start" }),
        })
        .catch((err: unknown) => {
          logger.warn({ err, agentId, turnId }, "Could not fold branch switches into the turn");
          return null;
        });
      return { endCommit: end.commit, startCommit: landed ?? start.commit };
    } catch (err) {
      logger.warn({ err, agentId, turnId }, "Turn end checkpoint failed");
      return unchanged;
    }
  }

  function endTurn(agentId: string, turnId: string, timestamp: string | undefined): void {
    const turn = active.get(agentId);
    if (turn?.turnId !== turnId) return;
    active.delete(agentId);
    const endedAt = timestamp ?? new Date().toISOString();
    enqueue(agentId, async () => {
      const start = turn.start;
      if (!start) return;
      // Whatever the capture did, the turn ends: a failed capture leaves endCommit null.
      const { endCommit, startCommit } = await captureEnd({ agentId, turnId, turn, start });
      const agentTitle = await resolveTitle(agentId).catch(() => null);
      const endRefs = endCommit ? [checkpointRef({ agentId, turnId, side: "end" })] : [];
      await recordOrDrop({ commonDir: start.repo.commonDir, refs: endRefs }, () =>
        store.end({
          agentId,
          turnId,
          agentTitle,
          prompt: turn.prompt,
          endedAt,
          startCommit,
          endCommit,
        }),
      );
    });
  }

  function observe(event: AgentManagerEvent): void {
    if (event.type === "agent_removed") {
      void removeAgent(event.agentId);
      return;
    }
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
    await cleanup;
  }

  function purge(): Promise<void> {
    return runCleanup(async () => {
      if (!isEnabled()) await pruner.removeAll();
    });
  }

  function removeAgent(agentId: string): Promise<void> {
    // A turn still open would capture an end nothing records.
    active.delete(agentId);
    return runCleanup(() => pruner.removeAgent(agentId));
  }

  function sweep(): Promise<void> {
    return runCleanup(() => pruner.sweep());
  }

  const unsubscribe = agents.subscribe(observe, { replayState: false });
  // A purge or deletion cut short by a restart finishes here.
  void (isEnabled() ? sweep() : purge());
  const sweepTimer = setInterval(() => void (isEnabled() ? sweep() : purge()), SWEEP_INTERVAL_MS);
  sweepTimer.unref();

  return {
    async list(cwd, limit = DEFAULT_LIST_LIMIT) {
      const repo = isEnabled()
        ? await resolveCheckpointRepository(cwd, { forRequest: true })
        : null;
      return repo ? store.list({ repoRoot: repo.root, limit }) : [];
    },
    settled,
    purge,
    removeAgent,
    sweep,
    dispose() {
      clearInterval(sweepTimer);
      unsubscribe();
    },
  };
}
