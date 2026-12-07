import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
import { captureCheckpoint, checkpointRef, landBranchSwitches } from "./capture.js";
import type { RetentionLimits } from "./prune.js";
import { createCheckoutTurns, type CheckpointGit, type CheckoutTurns } from "./service.js";
import { checkoutTurnsSchema, createCheckoutTurnStore, type CheckoutTurnStore } from "./store.js";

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
  store: CheckoutTurnStore;
  setEnabled(enabled: boolean): void;
  /** The agent stops counting as active, as an archive or deletion leaves it. */
  retire(agentId: string): void;
  advanceClock(ms: number): void;
  emit(event: AgentManagerEvent): void;
  startTurn(agentId: string, turnId: string, prompt?: string): void;
  endTurn(agentId: string, turnId: string): void;
}

function createHarness(input: {
  agents: Record<string, string>;
  limits?: Partial<RetentionLimits>;
  database?: DaemonDatabase;
  checkpointGit?: CheckpointGit;
  wrapStore?: (store: CheckoutTurnStore) => CheckoutTurnStore;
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
  let clockOffset = 0;
  const retired = new Set<string>();
  const baseStore = createCheckoutTurnStore(database);
  const store = input.wrapStore ? input.wrapStore(baseStore) : baseStore;
  const turns = createCheckoutTurns({
    store,
    checkpointGit: input.checkpointGit,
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
    isAgentActive: async (agentId) => agentId in input.agents && !retired.has(agentId),
    logger: createTestLogger(),
    limits: input.limits,
    now: () => Date.now() + clockOffset,
  });
  cleanups.push(() => turns.dispose());
  function emit(event: AgentManagerEvent) {
    for (const subscriber of subscribers) subscriber(event);
  }
  return {
    turns,
    store,
    setEnabled(next) {
      enabled = next;
    },
    retire(agentId) {
      retired.add(agentId);
    },
    advanceClock(ms) {
      clockOffset += ms;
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
    const harness = createHarness({ agents: { a1: repo }, limits: { perCheckout: 2 } });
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

const DAY_MS = 24 * 60 * 60 * 1000;

/** Everything cleanup must leave alone: branches, tags, HEAD, stash and the index's bytes. */
function userGitState(repo: string): string {
  const refs = git(
    repo,
    "for-each-ref",
    "--format=%(refname) %(objectname)",
    "refs/heads",
    "refs/tags",
  );
  const stash = git(repo, "stash", "list", "--format=%H");
  const head = git(repo, "rev-parse", "HEAD");
  const indexPath = git(repo, "rev-parse", "--path-format=absolute", "--git-path", "index");
  const index = readFileSync(indexPath).toString("base64");
  return [refs, stash, head, index].join("\n");
}

/** A repo with a tag, a stash entry and a staged file, so cleanup has user state to break. */
function makeUserRepo(): string {
  const repo = makeRepo();
  git(repo, "tag", "v1");
  writeFileSync(join(repo, "tracked.txt"), "stashed\n");
  git(repo, "stash");
  writeFileSync(join(repo, "staged.txt"), "staged\n");
  git(repo, "add", "staged.txt");
  return repo;
}

function checkpointRefs(repo: string): string[] {
  return git(repo, "for-each-ref", "--format=%(refname)", "refs/paseo/")
    .split("\n")
    .filter(Boolean);
}

async function recordTurn(harness: Harness, agentId: string, turnId: string): Promise<void> {
  harness.startTurn(agentId, turnId);
  harness.endTurn(agentId, turnId);
  await harness.turns.settled();
}

describe("checkpoint lifecycle", () => {
  it("deletes an archived agent's refs, records and scratch index, keeping other agents'", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({ agents: { a1: repo, a2: repo } });
    await recordTurn(harness, "a1", "t1");
    await recordTurn(harness, "a2", "t2");
    const state = userGitState(repo);
    const scratch = join(repo, ".git", "paseo-checkpoint-indexes");
    expect(readdirSync(scratch)).toHaveLength(2);

    harness.retire("a1");
    await harness.turns.removeAgent("a1");

    expect(checkpointRefs(repo)).toEqual([
      "refs/paseo/checkpoints/a2/t2/end",
      "refs/paseo/checkpoints/a2/t2/start",
    ]);
    expect(harness.store.all().map((turn) => turn.agentId)).toEqual(["a2"]);
    expect(readdirSync(scratch)).toHaveLength(1);
    expect(userGitState(repo)).toBe(state);
  });

  it("deletes a deleted agent's checkpoints when the agent is removed", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({ agents: { a1: repo } });
    await recordTurn(harness, "a1", "t1");
    const state = userGitState(repo);

    harness.emit({ type: "agent_removed", agentId: "a1", internal: false });
    await harness.turns.settled();

    expect(checkpointRefs(repo)).toEqual([]);
    expect(harness.store.all()).toEqual([]);
    expect(userGitState(repo)).toBe(state);
  });

  it("cleans a linked worktree's checkpoints from the main repo's common dir", async () => {
    const main = makeUserRepo();
    const worktree = join(tempDir("checkout-turns-wt-"), "feature");
    git(main, "worktree", "add", "-q", "-b", "feature", worktree);
    const harness = createHarness({ agents: { a1: worktree, a2: worktree } });
    await recordTurn(harness, "a1", "t1");
    await recordTurn(harness, "a2", "t2");
    const scratch = join(main, ".git", "paseo-checkpoint-indexes");
    expect(checkpointRefs(main)).toHaveLength(4);
    expect(readdirSync(scratch)).toHaveLength(2);

    // Archiving the workspace archives its agent; a second agent's worktree vanishes outside Paseo.
    harness.retire("a1");
    await harness.turns.removeAgent("a1");
    const state = userGitState(main);
    git(main, "worktree", "remove", "--force", worktree);
    await harness.turns.sweep();

    expect(checkpointRefs(main)).toEqual([]);
    expect(harness.store.all()).toEqual([]);
    expect(readdirSync(scratch)).toEqual([]);
    expect(userGitState(main)).toBe(state);
  });

  it("keeps a deleted branch's commits only until retention drops the turn", async () => {
    const repo = makeUserRepo();
    git(repo, "checkout", "-q", "-b", "doomed");
    writeFileSync(join(repo, "doomed.txt"), "only on the doomed branch\n");
    git(repo, "add", "doomed.txt");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-qm", "doomed work");
    const doomed = git(repo, "rev-parse", "HEAD");
    const harness = createHarness({ agents: { a1: repo } });
    await recordTurn(harness, "a1", "t1");
    git(repo, "checkout", "-q", "main");
    git(repo, "branch", "-D", "doomed");
    expect(git(repo, "for-each-ref", "--contains", doomed, "--format=%(refname)")).toContain(
      "refs/paseo/checkpoints/a1/t1/start",
    );
    const state = userGitState(repo);

    harness.advanceClock(15 * DAY_MS);
    await harness.turns.sweep();

    expect(git(repo, "for-each-ref", "--contains", doomed)).toBe("");
    expect(harness.store.all()).toEqual([]);
    expect(userGitState(repo)).toBe(state);
  });

  it("drops the records of a repository deleted outside Paseo", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({ agents: { a1: repo } });
    await recordTurn(harness, "a1", "t1");

    rmSync(repo, { recursive: true, force: true });
    await harness.turns.sweep();

    expect(harness.store.all()).toEqual([]);
  });

  it("removes orphaned refs, records whose refs are gone, and idle or unknown scratch indexes", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({ agents: { a1: repo } });
    await recordTurn(harness, "a1", "kept");
    await recordTurn(harness, "a1", "refless");
    git(repo, "update-ref", "-d", "refs/paseo/checkpoints/a1/refless/start");
    git(repo, "update-ref", "refs/paseo/checkpoints/ghost/t9/start", "HEAD");
    const scratch = join(repo, ".git", "paseo-checkpoint-indexes");
    const [live] = readdirSync(scratch);
    mkdirSync(join(scratch, "unknown"));
    const state = userGitState(repo);

    await harness.turns.sweep();

    expect(checkpointRefs(repo)).toEqual([
      "refs/paseo/checkpoints/a1/kept/end",
      "refs/paseo/checkpoints/a1/kept/start",
    ]);
    expect(harness.store.all().map((turn) => turn.turnId)).toEqual(["kept"]);
    expect(readdirSync(scratch)).toEqual([live]);
    expect(userGitState(repo)).toBe(state);

    harness.advanceClock(15 * DAY_MS);
    await harness.turns.sweep();
    expect(existsSync(join(scratch, live!))).toBe(false);
  });

  it("caps turns across every repository and drops the oldest first", async () => {
    const first = makeUserRepo();
    const second = makeUserRepo();
    const harness = createHarness({ agents: { a1: first, a2: second }, limits: { total: 2 } });
    await recordTurn(harness, "a1", "t1");
    await recordTurn(harness, "a2", "t2");
    await recordTurn(harness, "a1", "t3");
    const states = [userGitState(first), userGitState(second)];

    await harness.turns.sweep();

    expect(harness.store.all().map((turn) => turn.turnId)).toEqual(["t3", "t2"]);
    expect(checkpointRefs(first)).toEqual([
      "refs/paseo/checkpoints/a1/t3/end",
      "refs/paseo/checkpoints/a1/t3/start",
    ]);
    expect([userGitState(first), userGitState(second)]).toEqual(states);
  });

  it("prunes a turn whose end was never captured, start ref included", async () => {
    const repo = makeUserRepo();
    const database = openDaemonDatabase({
      path: join(tempDir("checkout-turns-home-"), "paseo.db"),
      modules: [checkoutTurnsSchema],
      logger: createTestLogger(),
    });
    cleanups.push(() => database.close());
    const crashed = createHarness({ agents: { a1: repo }, database });
    crashed.startTurn("a1", "t1");
    await crashed.turns.settled();
    crashed.turns.dispose();

    const restarted = createHarness({ agents: { a1: repo }, database });
    await restarted.turns.settled();
    const [turn] = await restarted.turns.list(repo);
    expect(turn).toMatchObject({ endRev: null });
    expect(turn!.endedAt).not.toBeNull();
    const state = userGitState(repo);

    restarted.advanceClock(15 * DAY_MS);
    await restarted.turns.sweep();

    expect(restarted.store.all()).toEqual([]);
    expect(checkpointRefs(repo)).toEqual([]);
    expect(userGitState(repo)).toBe(state);
  });
});

describe("checkpoint failures and concurrency", () => {
  function failingEnd(): CheckpointGit {
    return {
      captureCheckpoint: async (input) => {
        if (input.ref.endsWith("/end")) throw new Error("end capture failed");
        return captureCheckpoint(input);
      },
      landBranchSwitches,
    };
  }

  it("ends the turn without an end checkpoint when the end capture fails", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({ agents: { a1: repo }, checkpointGit: failingEnd() });

    await recordTurn(harness, "a1", "t1");

    const [turn] = await harness.turns.list(repo);
    expect(turn!.endedAt).not.toBeNull();
    expect(turn!.endRev).toBeNull();
    expect(checkpointRefs(repo)).toEqual(["refs/paseo/checkpoints/a1/t1/start"]);
  });

  it("ends the turn with its end checkpoint when folding branch switches fails", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({
      agents: { a1: repo },
      checkpointGit: {
        captureCheckpoint,
        landBranchSwitches: async () => {
          throw new Error("reflog unreadable");
        },
      },
    });

    await recordTurn(harness, "a1", "t1");

    const [turn] = await harness.turns.list(repo);
    expect(turn!.endRev).toBe(git(repo, "rev-parse", "refs/paseo/checkpoints/a1/t1/end"));
  });

  it("records nothing when the start capture fails and recovers on the next turn", async () => {
    const repo = makeUserRepo();
    let failStart = true;
    const harness = createHarness({
      agents: { a1: repo },
      checkpointGit: {
        captureCheckpoint: async (input) => {
          if (failStart) throw new Error("start capture failed");
          return captureCheckpoint(input);
        },
        landBranchSwitches,
      },
    });

    await recordTurn(harness, "a1", "t1");
    expect(harness.store.all()).toEqual([]);
    expect(checkpointRefs(repo)).toEqual([]);

    failStart = false;
    await recordTurn(harness, "a1", "t2");
    expect(harness.store.all().map((turn) => turn.turnId)).toEqual(["t2"]);
  });

  it("deletes refs whose record could not be written", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({
      agents: { a1: repo },
      wrapStore: (store) => ({
        ...store,
        end: () => {
          throw new Error("database closed");
        },
      }),
    });

    await recordTurn(harness, "a1", "t1");

    expect(checkpointRefs(repo)).toEqual(["refs/paseo/checkpoints/a1/t1/start"]);
  });

  it("prunes one repository from two agents without losing a running turn", async () => {
    const repo = makeUserRepo();
    const harness = createHarness({ agents: { a1: repo, a2: repo }, limits: { perCheckout: 1 } });
    harness.startTurn("a1", "running");
    for (const turnId of ["t1", "t2", "t3"]) {
      harness.startTurn("a2", turnId);
      harness.endTurn("a2", turnId);
    }
    await harness.turns.settled();
    await harness.turns.sweep();

    const turns = harness.store.all();
    expect(turns.map((turn) => turn.turnId).toSorted()).toEqual(["running", "t3"]);
    expect(checkpointRefs(repo)).toEqual([
      "refs/paseo/checkpoints/a1/running/start",
      "refs/paseo/checkpoints/a2/t3/end",
      "refs/paseo/checkpoints/a2/t3/start",
    ]);
  });

  it("counts only surviving turns toward the caps", async () => {
    const liveRepo = makeUserRepo();
    const goneRepo = makeUserRepo();
    const harness = createHarness({
      agents: { live: liveRepo, gone: goneRepo },
      limits: { total: 2 },
    });
    await recordTurn(harness, "live", "l1");
    await recordTurn(harness, "live", "l2");
    await recordTurn(harness, "gone", "g1");
    await recordTurn(harness, "gone", "g2");
    harness.retire("gone");

    await harness.turns.sweep();

    // The departed agent's newer turns no longer hold the two global slots.
    expect(harness.store.all().map((turn) => turn.turnId)).toEqual(["l2", "l1"]);
    expect(checkpointRefs(goneRepo)).toEqual([]);
  });
});
