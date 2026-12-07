import { access, readdir, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type pino from "pino";
import {
  checkpointRef,
  deleteCheckpointRefs,
  listCheckpointRefs,
  scratchDirectory,
  scratchRoot,
} from "./capture.js";
import type { CheckoutTurnStore, StoredTurnKey } from "./store.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Checkpoints must never pile up. Every path that deletes them goes through this module: the
 * per-checkout cap after each capture, an archived or deleted agent, the host setting switched
 * off, and the sweep at daemon start and once a day. Refs go before their rows, so a deletion cut
 * short leaves rows that the next sweep finds and finishes, never refs nothing points at.
 *
 * Deleting only ever touches `refs/paseo/checkpoints/` and Paseo's scratch indexes: never a
 * branch, tag, the user's index, stash or HEAD. A checkpoint keeps the commits it was taken on
 * reachable, including a deleted branch's, until retention drops its turn.
 */
export interface RetentionLimits {
  perCheckout: number;
  maxAgeMs: number;
  /** Across every repository the daemon captured. */
  total: number;
  scratchIdleMs: number;
  scratchPerRepository: number;
}

export const DEFAULT_RETENTION: RetentionLimits = {
  perCheckout: 50,
  maxAgeMs: 14 * DAY_MS,
  total: 500,
  scratchIdleMs: 14 * DAY_MS,
  scratchPerRepository: 32,
};

export interface CheckpointPrunerOptions {
  store: CheckoutTurnStore;
  /** False for an agent that was archived or deleted. */
  isAgentActive(agentId: string): Promise<boolean>;
  logger: pino.Logger;
  limits?: Partial<RetentionLimits>;
  now?: () => number;
}

export interface CheckpointPruner {
  /** Applies the per-checkout cap; runs after each start capture. */
  pruneCheckout(repoRoot: string): Promise<void>;
  removeAgent(agentId: string): Promise<void>;
  /** Deletes everything recorded; the host setting was switched off. */
  removeAll(): Promise<void>;
  /** Retention, departed agents, vanished repositories, orphaned refs and idle scratch indexes. */
  sweep(): Promise<void>;
}

function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

function refsOf(turn: StoredTurnKey): string[] {
  return [checkpointRef({ ...turn, side: "start" }), checkpointRef({ ...turn, side: "end" })];
}

function scratchNameOf(turn: StoredTurnKey): string {
  return basename(
    scratchDirectory({ root: turn.repoRoot, commonDir: turn.gitCommonDir }, turn.agentId),
  );
}

export function createCheckpointPruner(options: CheckpointPrunerOptions): CheckpointPruner {
  const { store, logger } = options;
  const limits: RetentionLimits = { ...DEFAULT_RETENTION, ...options.limits };
  const now = options.now ?? Date.now;

  /** Deletes the turns' refs, then their rows, one repository at a time. */
  async function removeTurns(turns: StoredTurnKey[]): Promise<void> {
    for (const [commonDir, group] of groupBy(turns, (turn) => turn.gitCommonDir)) {
      try {
        // A repository that is gone took its refs with it; only the rows remain.
        if (await exists(commonDir)) await deleteCheckpointRefs(commonDir, group.flatMap(refsOf));
        store.remove(group);
      } catch (err) {
        logger.warn({ err, commonDir }, "Could not delete turn checkpoints");
      }
    }
  }

  async function removeScratch(commonDir: string, keep: ReadonlySet<string>): Promise<void> {
    const root = scratchRoot(commonDir);
    const entries = await readdir(root).catch(() => [] as string[]);
    const dated = await Promise.all(
      entries.map(async (entry) => {
        const info = await stat(join(root, entry)).catch(() => null);
        return { entry, at: info?.mtimeMs ?? 0 };
      }),
    );
    const newestFirst = dated.toSorted((left, right) => right.at - left.at);
    for (const [index, { entry, at }] of newestFirst.entries()) {
      const idle = now() - at > limits.scratchIdleMs;
      if (keep.has(entry) && !idle && index < limits.scratchPerRepository) continue;
      await rm(join(root, entry), { recursive: true, force: true });
    }
  }

  /** Refs no row points at, and rows whose start ref is gone, in each repository still on disk. */
  async function reconcileRepository(commonDir: string): Promise<void> {
    if (!(await exists(commonDir))) return;
    const turns = store.all().filter((turn) => turn.gitCommonDir === commonDir);
    const refs = new Set(await listCheckpointRefs(commonDir));
    const expected = new Set(turns.flatMap(refsOf));
    await deleteCheckpointRefs(
      commonDir,
      [...refs].filter((ref) => !expected.has(ref)),
    );
    const startless = turns.filter((turn) => !refs.has(checkpointRef({ ...turn, side: "start" })));
    await removeTurns(startless);
    const kept = turns.filter((turn) => !startless.includes(turn));
    await removeScratch(commonDir, new Set(kept.map(scratchNameOf)));
  }

  async function selectExpired(turns: StoredTurnKey[]): Promise<StoredTurnKey[]> {
    const activeAgents = new Map<string, boolean>();
    for (const agentId of new Set(turns.map((turn) => turn.agentId))) {
      activeAgents.set(agentId, await options.isAgentActive(agentId));
    }
    const presentRoots = new Map<string, boolean>();
    for (const root of new Set(turns.map((turn) => turn.repoRoot))) {
      presentRoots.set(root, await exists(root));
    }
    const departed = turns.filter(
      (turn) => !activeAgents.get(turn.agentId) || !presentRoots.get(turn.repoRoot),
    );
    // Retention never takes a running turn, and only turns that survive count toward the caps.
    const tooOld = turns.filter(
      (turn) =>
        !turn.isRunning &&
        !departed.includes(turn) &&
        now() - Date.parse(turn.startedAt) > limits.maxAgeMs,
    );
    const survivors = turns.filter((turn) => !departed.includes(turn) && !tooOld.includes(turn));
    return [...departed, ...tooOld, ...overCaps(survivors)];
  }

  /** Survivors, newest first, past the per-checkout or total cap; running turns are kept. */
  function overCaps(survivors: StoredTurnKey[]): StoredTurnKey[] {
    const perCheckout = new Map<string, number>();
    return survivors.filter((turn, index) => {
      const rank = perCheckout.get(turn.repoRoot) ?? 0;
      perCheckout.set(turn.repoRoot, rank + 1);
      const overCap = rank >= limits.perCheckout || index >= limits.total;
      return overCap && !turn.isRunning;
    });
  }

  return {
    async pruneCheckout(repoRoot) {
      const turns = store.all().filter((turn) => turn.repoRoot === repoRoot);
      await removeTurns(turns.slice(limits.perCheckout).filter((turn) => !turn.isRunning));
    },
    async removeAgent(agentId) {
      const turns = store.all().filter((turn) => turn.agentId === agentId);
      await removeTurns(turns);
      for (const turn of turns) {
        await rm(scratchDirectory({ root: turn.repoRoot, commonDir: turn.gitCommonDir }, agentId), {
          recursive: true,
          force: true,
        });
      }
    },
    async removeAll() {
      for (const [commonDir, turns] of groupBy(store.all(), (turn) => turn.gitCommonDir)) {
        try {
          if (await exists(commonDir)) {
            await deleteCheckpointRefs(commonDir, await listCheckpointRefs(commonDir));
            await rm(scratchRoot(commonDir), { recursive: true, force: true });
          }
          store.remove(turns);
        } catch (err) {
          logger.warn({ err, commonDir }, "Could not delete turn checkpoints");
        }
      }
    },
    async sweep() {
      const turns = store.all();
      await removeTurns(await selectExpired(turns));
      for (const commonDir of new Set(turns.map((turn) => turn.gitCommonDir))) {
        await reconcileRepository(commonDir).catch((err: unknown) =>
          logger.warn({ err, commonDir }, "Could not reconcile turn checkpoints"),
        );
      }
    },
  };
}
