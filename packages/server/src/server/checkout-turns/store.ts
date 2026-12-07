import type { CheckoutTurn } from "@getpaseo/protocol/messages";
import type { DaemonDatabase, SchemaModule } from "../database/index.js";

/**
 * One row per agent turn that ran in a git checkout. `repo_root` is the worktree the turn's
 * checkpoints captured; `git_common_dir` holds their refs and outlives a removed worktree.
 */
const SCHEMA_V1 = `
CREATE TABLE checkout_turns (
  agent_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  repo_root TEXT NOT NULL,
  git_common_dir TEXT NOT NULL,
  agent_title TEXT,
  prompt TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  start_commit TEXT NOT NULL,
  end_commit TEXT,
  PRIMARY KEY (agent_id, turn_id)
);

CREATE INDEX checkout_turns_by_root ON checkout_turns (repo_root, started_at DESC);
`;

export const checkoutTurnsSchema: SchemaModule = {
  name: "checkout_turns",
  migrations: [{ up: (sql) => sql.exec(SCHEMA_V1) }],
};

interface TurnRow {
  agent_id: string;
  turn_id: string;
  agent_title: string | null;
  prompt: string | null;
  started_at: string;
  ended_at: string | null;
  start_commit: string;
  end_commit: string | null;
}

export interface StartedTurn {
  agentId: string;
  turnId: string;
  repoRoot: string;
  gitCommonDir: string;
  agentTitle: string | null;
  prompt: string | null;
  startedAt: string;
  startCommit: string;
}

export interface EndedTurn {
  agentId: string;
  turnId: string;
  agentTitle: string | null;
  prompt: string | null;
  endedAt: string;
  /** Replaces the start checkpoint when a branch switch was folded into it. */
  startCommit: string;
  endCommit: string | null;
}

export interface PrunedTurn {
  agentId: string;
  turnId: string;
  gitCommonDir: string;
}

export interface CheckoutTurnStore {
  start(turn: StartedTurn): void;
  end(turn: EndedTurn): void;
  list(input: { repoRoot: string; limit: number }): CheckoutTurn[];
  /** Deletes the rows past the newest `keep` of a worktree and returns them. */
  prune(input: { repoRoot: string; keep: number }): PrunedTurn[];
  /** A turn left running by a stopped daemon never ends; close it where it stood. */
  closeRunning(endedAt: string): void;
  /** Every git common dir holding recorded checkpoints. */
  listCommonDirs(): string[];
  deleteCommonDir(gitCommonDir: string): void;
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

// node:sqlite truncates TEXT at the first NUL byte and replaces lone surrogates.
function cleanText(value: string | null): string | null {
  if (value === null) return null;
  return value.replaceAll("\0", "").replace(LONE_SURROGATE, "\uFFFD");
}

function toTurn(row: TurnRow): CheckoutTurn {
  return {
    agentId: row.agent_id,
    turnId: row.turn_id,
    agentTitle: row.agent_title,
    prompt: row.prompt,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    startRev: row.start_commit,
    endRev: row.end_commit,
  };
}

export function createCheckoutTurnStore(database: DaemonDatabase): CheckoutTurnStore {
  return {
    start(turn) {
      database.write((sql) =>
        sql.run(
          "INSERT OR REPLACE INTO checkout_turns (agent_id, turn_id, repo_root, git_common_dir, " +
            "agent_title, prompt, started_at, start_commit) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          turn.agentId,
          turn.turnId,
          turn.repoRoot,
          turn.gitCommonDir,
          cleanText(turn.agentTitle),
          cleanText(turn.prompt),
          turn.startedAt,
          turn.startCommit,
        ),
      );
    },
    end(turn) {
      database.write((sql) =>
        sql.run(
          "UPDATE checkout_turns SET agent_title = COALESCE(?, agent_title), " +
            "prompt = COALESCE(?, prompt), ended_at = ?, start_commit = ?, end_commit = ? " +
            "WHERE agent_id = ? AND turn_id = ?",
          cleanText(turn.agentTitle),
          cleanText(turn.prompt),
          turn.endedAt,
          turn.startCommit,
          turn.endCommit,
          turn.agentId,
          turn.turnId,
        ),
      );
    },
    list({ repoRoot, limit }) {
      return database
        .read((sql) =>
          sql.all<TurnRow>(
            "SELECT * FROM checkout_turns WHERE repo_root = ? " +
              "ORDER BY started_at DESC, rowid DESC LIMIT ?",
            repoRoot,
            limit,
          ),
        )
        .map(toTurn);
    },
    prune({ repoRoot, keep }) {
      return database.write((sql) => {
        const stale = sql.all<{ agent_id: string; turn_id: string; git_common_dir: string }>(
          "SELECT agent_id, turn_id, git_common_dir FROM checkout_turns WHERE repo_root = ? " +
            "ORDER BY started_at DESC, rowid DESC LIMIT -1 OFFSET ?",
          repoRoot,
          keep,
        );
        for (const row of stale) {
          sql.run(
            "DELETE FROM checkout_turns WHERE agent_id = ? AND turn_id = ?",
            row.agent_id,
            row.turn_id,
          );
        }
        return stale.map((row) => ({
          agentId: row.agent_id,
          turnId: row.turn_id,
          gitCommonDir: row.git_common_dir,
        }));
      });
    },
    closeRunning(endedAt) {
      database.write((sql) =>
        sql.run("UPDATE checkout_turns SET ended_at = ? WHERE ended_at IS NULL", endedAt),
      );
    },
    listCommonDirs() {
      return database
        .read((sql) =>
          sql.all<{ git_common_dir: string }>("SELECT DISTINCT git_common_dir FROM checkout_turns"),
        )
        .map((row) => row.git_common_dir);
    },
    deleteCommonDir(gitCommonDir) {
      database.write((sql) =>
        sql.run("DELETE FROM checkout_turns WHERE git_common_dir = ?", gitCommonDir),
      );
    },
  };
}
