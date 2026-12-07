import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_CAPTURED_FILE_BYTES,
  captureCheckpoint,
  landBranchSwitches,
  resolveCheckpointRepository,
  scratchDirectory,
  type CheckpointRepository,
} from "./capture.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeRepo(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "turn-capture-")));
  tempDirs.push(dir);
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  writeFileSync(join(dir, ".gitignore"), "ignored.log\n");
  writeFileSync(join(dir, "tracked.txt"), "base\n");
  git(dir, "add", ".");
  git(dir, "-c", "commit.gpgsign=false", "commit", "-m", "base");
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

async function repoAt(cwd: string): Promise<CheckpointRepository> {
  const repo = await resolveCheckpointRepository(cwd);
  if (!repo) throw new Error(`${cwd} is not a git checkout`);
  return repo;
}

async function capture(cwd: string, scope: string, ref: string): Promise<string> {
  const { commit } = await captureCheckpoint({ repo: await repoAt(cwd), scope, ref });
  return commit;
}

function treeFiles(cwd: string, rev: string): string[] {
  return git(cwd, "ls-tree", "-r", "--name-only", rev).split("\n");
}

describe("turn checkpoint capture", () => {
  it("commits untracked files, skips ignored ones and leaves the user's index and HEAD alone", async () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "tracked.txt"), "edited\n");
    writeFileSync(join(repo, "staged.txt"), "staged\n");
    git(repo, "add", "staged.txt");
    writeFileSync(join(repo, "untracked.txt"), "new\n");
    writeFileSync(join(repo, "ignored.log"), "noise\n");
    // status refreshes the index, so read it before taking the index's bytes and mtime.
    const status = git(repo, "status", "--porcelain");
    const head = git(repo, "rev-parse", "HEAD");
    const indexPath = join(repo, ".git", "index");
    const indexBefore = readFileSync(indexPath);
    const indexMtime = statSync(indexPath).mtimeMs;

    const commit = await capture(repo, "agent-1", "refs/paseo/checkpoints/agent-1/turn-1/start");

    expect(git(repo, "rev-parse", "refs/paseo/checkpoints/agent-1/turn-1/start")).toBe(commit);
    expect(git(repo, "rev-parse", `${commit}^`)).toBe(head);
    expect(treeFiles(repo, commit)).toEqual([
      ".gitignore",
      "staged.txt",
      "tracked.txt",
      "untracked.txt",
    ]);
    expect(git(repo, "show", `${commit}:tracked.txt`)).toBe("edited");
    expect(readFileSync(indexPath).equals(indexBefore)).toBe(true);
    expect(statSync(indexPath).mtimeMs).toBe(indexMtime);
    expect(git(repo, "rev-parse", "HEAD")).toBe(head);
    expect(git(repo, "status", "--porcelain")).toBe(status);
    expect(git(repo, "stash", "list")).toBe("");
  });

  it("keeps a scratch index per scope whose captures match a fresh rebuild", async () => {
    const repo = makeRepo();
    const scope = "agent-kept";
    await capture(repo, scope, "refs/paseo/test/kept/1");
    const directory = scratchDirectory(await repoAt(repo), scope);
    expect(existsSync(join(directory, "index"))).toBe(true);
    expect(existsSync(join(directory, "meta.json"))).toBe(true);

    const steps: Array<() => void> = [
      () => writeFileSync(join(repo, "untracked.txt"), "one\n"),
      () => writeFileSync(join(repo, "tracked.txt"), "two\n"),
      // A rebuilt index skips a file .gitignore starts to exclude; the kept one must too.
      () => writeFileSync(join(repo, ".gitignore"), "ignored.log\nuntracked.txt\n"),
      () => {
        git(repo, "add", "-A");
        git(repo, "-c", "commit.gpgsign=false", "commit", "-m", "move HEAD");
      },
      () => rmSync(join(repo, "tracked.txt")),
    ];
    for (const [index, step] of steps.entries()) {
      step();
      const kept = await capture(repo, scope, `refs/paseo/test/kept/${index + 2}`);
      const fresh = await capture(repo, `fresh-${index}`, `refs/paseo/test/fresh/${index}`);
      expect(git(repo, "rev-parse", `${kept}^{tree}`)).toBe(
        git(repo, "rev-parse", `${fresh}^{tree}`),
      );
    }
    expect(existsSync(join(directory, "index"))).toBe(true);
  });

  it("folds a branch switch during the turn into its start checkpoint", async () => {
    const repo = makeRepo();
    git(repo, "checkout", "-q", "-b", "other");
    writeFileSync(join(repo, "other.txt"), "from the other branch\n");
    git(repo, "add", ".");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-m", "other work");
    git(repo, "checkout", "-q", "main");
    const startRepo = await repoAt(repo);
    const startedAt = new Date(Date.now() - 1000);
    const { commit: start } = await captureCheckpoint({
      repo: startRepo,
      scope: "a",
      ref: "refs/paseo/t/start",
    });

    writeFileSync(join(repo, "agent.txt"), "agent edit\n");
    git(repo, "checkout", "-q", "other");
    const endRepo = await repoAt(repo);
    const { commit: end } = await captureCheckpoint({
      repo: endRepo,
      scope: "a",
      ref: "refs/paseo/t/end",
    });
    const landed = await landBranchSwitches({
      repo: endRepo,
      startCommit: start,
      startHead: startRepo.head,
      startedAt,
      ref: "refs/paseo/t/start",
    });

    expect(git(repo, "diff", "--name-only", start, end).split("\n")).toEqual([
      "agent.txt",
      "other.txt",
    ]);
    expect(landed).not.toBeNull();
    expect(git(repo, "diff", "--name-only", landed!, end)).toBe("agent.txt");
    expect(git(repo, "rev-parse", "refs/paseo/t/start")).toBe(landed);
  });

  it("returns no switch when the turn only committed", async () => {
    const repo = makeRepo();
    const startRepo = await repoAt(repo);
    const { commit: start } = await captureCheckpoint({
      repo: startRepo,
      scope: "a",
      ref: "refs/paseo/c/start",
    });
    writeFileSync(join(repo, "agent.txt"), "agent edit\n");
    git(repo, "add", ".");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-m", "agent commit");

    const landed = await landBranchSwitches({
      repo: await repoAt(repo),
      startCommit: start,
      startHead: startRepo.head,
      startedAt: new Date(Date.now() - 1000),
      ref: "refs/paseo/c/start",
    });

    expect(landed).toBeNull();
  });

  it("captures a checkout with a submodule as its gitlink", async () => {
    const library = makeRepo();
    const repo = makeRepo();
    git(repo, "-c", "protocol.file.allow=always", "submodule", "add", "-q", library, "lib");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-qm", "add submodule");
    writeFileSync(join(repo, "lib", "tracked.txt"), "dirty inside the submodule\n");

    const commit = await capture(repo, "agent-sub", "refs/paseo/sub/start");

    expect(git(repo, "ls-tree", commit, "lib")).toMatch(/^160000 commit [0-9a-f]+\tlib$/);
  });

  it("captures during a merge conflict and leaves the unmerged index byte-identical", async () => {
    const repo = makeRepo();
    git(repo, "checkout", "-q", "-b", "theirs");
    writeFileSync(join(repo, "tracked.txt"), "theirs\n");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-qam", "theirs");
    git(repo, "checkout", "-q", "main");
    writeFileSync(join(repo, "tracked.txt"), "ours\n");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-qam", "ours");
    expect(() => git(repo, "merge", "theirs")).toThrow();
    const unmerged = git(repo, "ls-files", "-u");
    expect(unmerged).not.toBe("");
    const indexPath = join(repo, ".git", "index");
    const indexBefore = readFileSync(indexPath);

    const commit = await capture(repo, "agent-conflict", "refs/paseo/conflict/start");

    expect(git(repo, "show", `${commit}:tracked.txt`)).toContain("<<<<<<<");
    expect(readFileSync(indexPath).equals(indexBefore)).toBe(true);
    expect(git(repo, "ls-files", "-u")).toBe(unmerged);
  });

  it("captures an orphan branch after the kept index followed another HEAD", async () => {
    const repo = makeRepo();
    await capture(repo, "agent-orphan", "refs/paseo/orphan/1");
    git(repo, "checkout", "-q", "--orphan", "fresh");
    git(repo, "rm", "-rq", "--cached", ".");
    writeFileSync(join(repo, "orphan.txt"), "orphan\n");

    const commit = await capture(repo, "agent-orphan", "refs/paseo/orphan/2");

    expect(git(repo, "rev-list", "--parents", "-n1", commit)).toBe(commit);
    expect(treeFiles(repo, commit)).toContain("orphan.txt");
  });

  it("leaves new untracked files past the size cap out of the checkpoint", async () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "small.txt"), "small\n");
    // Sparse: the size is past the cap without writing the bytes.
    writeFileSync(join(repo, "huge.bin"), "");
    truncateSync(join(repo, "huge.bin"), MAX_CAPTURED_FILE_BYTES + 1);

    const { commit, skipped } = await captureCheckpoint({
      repo: await repoAt(repo),
      scope: "agent-huge",
      ref: "refs/paseo/huge/start",
    });

    expect(skipped).toEqual(["huge.bin"]);
    expect(treeFiles(repo, commit)).toEqual([".gitignore", "small.txt", "tracked.txt"]);
  });

  it("ignores a same-second checkout from before the turn when folding switches", async () => {
    const repo = makeRepo();
    git(repo, "checkout", "-q", "-b", "other");
    writeFileSync(join(repo, "other.txt"), "other\n");
    git(repo, "add", ".");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-qm", "other");
    git(repo, "checkout", "-q", "main");
    // The pre-turn checkouts above share the turn's start second.
    const startedAt = new Date(Math.floor(Date.now() / 1000) * 1000 - 1000);
    const startRepo = await repoAt(repo);
    const { commit: start } = await captureCheckpoint({
      repo: startRepo,
      scope: "a",
      ref: "refs/paseo/same/start",
    });
    writeFileSync(join(repo, "agent.txt"), "agent\n");
    git(repo, "add", "agent.txt");
    git(repo, "-c", "commit.gpgsign=false", "commit", "-qm", "agent commit");

    const landed = await landBranchSwitches({
      repo: await repoAt(repo),
      startCommit: start,
      startHead: startRepo.head,
      startedAt,
      ref: "refs/paseo/same/start",
    });

    expect(landed).toBeNull();
    expect(readdirSync(join(repo, ".git")).filter((entry) => entry.includes("switch"))).toEqual([]);
  });

  it("resolves no repository outside git", async () => {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "turn-capture-plain-")));
    tempDirs.push(dir);
    expect(await resolveCheckpointRepository(dir)).toBeNull();
  });
});
