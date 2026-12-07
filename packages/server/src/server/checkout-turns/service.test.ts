import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTestLogger } from "../../test-utils/test-logger.js";
import type { AgentManagerEvent, AgentSubscriber } from "../agent/agent-manager.js";
import { openDaemonDatabase, type DaemonDatabase } from "../database/index.js";
import { listComparison } from "../diff/git.js";
import { checkpointRef, createCheckoutTurns, type CheckoutTurns } from "./service.js";
import { checkoutTurnsSchema, createCheckoutTurnStore } from "./store.js";

const tempDirs: string[] = [];
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  tempDirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function makeRepo(): string {
  const dir = tempDir("checkout-turns-repo-");
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  writeFileSync(join(dir, "tracked.txt"), "base\n");
  git(dir, "add", ".");
  git(dir, "-c", "commit.gpgsign=false", "commit", "-m", "base");
  return dir;
}

interface Harness {
  turns: CheckoutTurns;
  setEnabled(enabled: boolean): void;
  emit(event: AgentManagerEvent): void;
  startTurn(agentId: string, turnId: string, prompt?: string): void;
  endTurn(agentId: string, turnId: string): void;
}

function createHarness(input: {
  agents: Record<string, string>;
  keepPerCheckout?: number;
  database?: DaemonDatabase;
  enabled?: boolean;
}): Harness {
  const database =
    input.database ??
    openDaemonDatabase({
      path: join(tempDir("checkout-turns-home-"), "paseo.db"),
      modules: [checkoutTurnsSchema],
      logger: createTestLogger(),
    });
  if (!input.database) cleanups.push(() => database.close());
  const subscribers = new Set<AgentSubscriber>();
  let enabled = input.enabled ?? true;
  const turns = createCheckoutTurns({
    store: createCheckoutTurnStore(database),
    agents: {
      subscribe(callback) {
        subscribers.add(callback);
        return () => subscribers.delete(callback);
      },
      getAgent: (agentId) => {
        const cwd = input.agents[agentId];
        return cwd ? { cwd, internal: false } : null;
      },
    },
    resolveTitle: async (agentId) => `Title of ${agentId}`,
    isEnabled: () => enabled,
    logger: createTestLogger(),
    keepPerCheckout: input.keepPerCheckout,
  });
  cleanups.push(() => turns.dispose());
  function emit(event: AgentManagerEvent) {
    for (const subscriber of subscribers) subscriber(event);
  }
  return {
    turns,
    setEnabled(next) {
      enabled = next;
    },
    emit,
    startTurn(agentId, turnId, prompt) {
      emit({
        type: "agent_stream",
        agentId,
        event: { type: "turn_started", provider: "claude", turnId },
      });
      if (prompt) {
        emit({
          type: "agent_stream",
          agentId,
          event: {
            type: "timeline",
            provider: "claude",
            turnId,
            item: { type: "user_message", text: prompt },
          },
        });
      }
    },
    endTurn(agentId, turnId) {
      emit({
        type: "agent_stream",
        agentId,
        event: { type: "turn_completed", provider: "claude", turnId },
      });
    },
  };
}

describe("checkout turns", () => {
  it("records a turn's checkpoints and diffs exactly what the turn changed", async () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "before.txt"), "edited before the turn\n");
    const harness = createHarness({ agents: { a1: repo } });

    harness.startTurn("a1", "t1", "  Fix   the\nparser  ");
    await harness.turns.settled();
    const [running] = await harness.turns.list(repo);
    expect(running).toMatchObject({
      agentId: "a1",
      turnId: "t1",
      agentTitle: "Title of a1",
      prompt: "Fix the parser",
      endedAt: null,
      endRev: null,
    });

    writeFileSync(join(repo, "tracked.txt"), "changed by the agent\n");
    writeFileSync(join(repo, "added.txt"), "new file\n");
    harness.endTurn("a1", "t1");
    await harness.turns.settled();

    const [turn] = await harness.turns.list(repo);
    expect(turn!.endedAt).not.toBeNull();
    expect(turn!.endRev).toBe(
      git(repo, "rev-parse", checkpointRef({ agentId: "a1", turnId: "t1", side: "end" })),
    );
    const comparison = await listComparison({
      cwd: repo,
      base: { kind: "rev", rev: turn!.startRev },
      head: { kind: "rev", rev: turn!.endRev! },
      highlight: false,
    });
    expect(comparison.files.map((file) => [file.entry.path, file.entry.change])).toEqual([
      ["added.txt", "added"],
      ["tracked.txt", "modified"],
    ]);
  });

  it("diffs a running turn against the worktree", async () => {
    const repo = makeRepo();
    const harness = createHarness({ agents: { a1: repo } });
    harness.startTurn("a1", "t1");
    await harness.turns.settled();
    writeFileSync(join(repo, "live.txt"), "written mid-turn\n");

    const [turn] = await harness.turns.list(repo);
    const comparison = await listComparison({
      cwd: repo,
      base: { kind: "rev", rev: turn!.startRev },
      head: { kind: "worktree" },
      highlight: false,
    });

    expect(comparison.files.map((file) => file.entry.path)).toEqual(["live.txt"]);
  });

  it("lists turns newest first for every cwd inside the checkout", async () => {
    const repo = makeRepo();
    const harness = createHarness({ agents: { a1: repo, a2: repo } });
    for (const [agentId, turnId] of [
      ["a1", "t1"],
      ["a2", "t2"],
    ] as const) {
      harness.startTurn(agentId, turnId);
      harness.endTurn(agentId, turnId);
      await harness.turns.settled();
    }

    const listed = await harness.turns.list(join(repo, "."), 1);

    expect(listed.map((turn) => turn.turnId)).toEqual(["t2"]);
  });

  it("records nothing outside git", async () => {
    const plain = tempDir("checkout-turns-plain-");
    const harness = createHarness({ agents: { a1: plain } });
    harness.startTurn("a1", "t1");
    harness.endTurn("a1", "t1");
    await harness.turns.settled();

    expect(await harness.turns.list(plain)).toEqual([]);
  });

  it("prunes the oldest turns of a checkout with their refs", async () => {
    const repo = makeRepo();
    const harness = createHarness({ agents: { a1: repo }, keepPerCheckout: 2 });
    for (const turnId of ["t1", "t2", "t3"]) {
      harness.startTurn("a1", turnId);
      harness.endTurn("a1", turnId);
      await harness.turns.settled();
    }

    const listed = await harness.turns.list(repo);

    expect(listed.map((turn) => turn.turnId)).toEqual(["t3", "t2"]);
    expect(git(repo, "for-each-ref", "--format=%(refname)", "refs/paseo/").split("\n")).toEqual([
      "refs/paseo/checkpoints/a1/t2/end",
      "refs/paseo/checkpoints/a1/t2/start",
      "refs/paseo/checkpoints/a1/t3/end",
      "refs/paseo/checkpoints/a1/t3/start",
    ]);
  });

  it("switched off, captures nothing and purges checkpoints without touching the user's git state", async () => {
    const repo = makeRepo();
    git(repo, "branch", "feature");
    writeFileSync(join(repo, "tracked.txt"), "stashed\n");
    git(repo, "stash");
    writeFileSync(join(repo, "staged.txt"), "staged\n");
    git(repo, "add", "staged.txt");
    const harness = createHarness({ agents: { a1: repo } });
    harness.startTurn("a1", "t1");
    harness.endTurn("a1", "t1");
    await harness.turns.settled();
    const scratch = join(repo, ".git", "paseo-checkpoint-indexes");
    expect(existsSync(scratch)).toBe(true);
    const branches = git(repo, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/");
    const stash = git(repo, "stash", "list", "--format=%H");
    const index = readFileSync(join(repo, ".git", "index"));

    harness.setEnabled(false);
    harness.startTurn("a1", "t2");
    harness.endTurn("a1", "t2");
    await harness.turns.purge();

    expect(git(repo, "for-each-ref", "refs/paseo/")).toBe("");
    expect(existsSync(scratch)).toBe(false);
    expect(git(repo, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/")).toBe(
      branches,
    );
    expect(git(repo, "stash", "list", "--format=%H")).toBe(stash);
    expect(readFileSync(join(repo, ".git", "index")).equals(index)).toBe(true);
    harness.setEnabled(true);
    expect(await harness.turns.list(repo)).toEqual([]);
  });

  it("finishes the purge at startup while switched off", async () => {
    const repo = makeRepo();
    const database = openDaemonDatabase({
      path: join(tempDir("checkout-turns-home-"), "paseo.db"),
      modules: [checkoutTurnsSchema],
      logger: createTestLogger(),
    });
    cleanups.push(() => database.close());
    const first = createHarness({ agents: { a1: repo }, database });
    first.startTurn("a1", "t1");
    first.endTurn("a1", "t1");
    await first.turns.settled();
    first.turns.dispose();

    const second = createHarness({ agents: { a1: repo }, database, enabled: false });
    await second.turns.purge();
    second.setEnabled(true);

    expect(await second.turns.list(repo)).toEqual([]);
    expect(git(repo, "for-each-ref", "refs/paseo/")).toBe("");
  });

  it("closes a turn switched off mid-turn without capturing its end", async () => {
    const repo = makeRepo();
    const harness = createHarness({ agents: { a1: repo } });
    harness.startTurn("a1", "t1");
    await harness.turns.settled();
    harness.setEnabled(false);
    harness.endTurn("a1", "t1");
    await harness.turns.settled();
    harness.setEnabled(true);

    const [turn] = await harness.turns.list(repo);

    expect(turn!.endedAt).not.toBeNull();
    expect(turn!.endRev).toBeNull();
  });

  it("closes a turn a stopped daemon left running", async () => {
    const repo = makeRepo();
    const database = openDaemonDatabase({
      path: join(tempDir("checkout-turns-home-"), "paseo.db"),
      modules: [checkoutTurnsSchema],
      logger: createTestLogger(),
    });
    cleanups.push(() => database.close());
    const first = createHarness({ agents: { a1: repo }, database });
    first.startTurn("a1", "t1");
    await first.turns.settled();
    first.turns.dispose();

    const second = createHarness({ agents: { a1: repo }, database });
    const [turn] = await second.turns.list(repo);

    expect(turn!.endedAt).not.toBeNull();
    expect(turn!.endRev).toBeNull();
  });
});
