import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createRunGitCommand, type RunGitCommand } from "../../utils/run-git-command.js";

/**
 * Checkpoints are commits of the whole worktree, untracked files included and ignored files left
 * out, written through a scratch index so the user's index, stash and HEAD never change. Each
 * scope keeps the index of its last capture under the git common dir, so the next `git add -A`
 * trusts the stat data of files it already hashed instead of rehashing the tree.
 */
const SCRATCH_DIRECTORY = "paseo-checkpoint-indexes";
const REFLOG_SCAN_LIMIT = 50;
/** A new untracked file past this size stays out of the checkpoint, so one stray build artifact
 * or dump cannot copy gigabytes into the object store. */
export const MAX_CAPTURED_FILE_BYTES = 50 * 1024 * 1024;
const STAT_BATCH = 64;

// Daemon-initiated work, so it waits in the background lane behind anything a user waits for.
const captureGit = createRunGitCommand("turn-checkpoint-capture", { priority: "background" });
const cleanupGit = createRunGitCommand("turn-checkpoint-cleanup", { priority: "background" });
const requestGit = createRunGitCommand("turn-checkpoint-list");

// The scratch index must never share state with the real one: no fsmonitor daemon answers, no
// split index whose shared file another writer could expire, no sparse index, and no
// assume-unchanged entries that would hide later edits from a kept index.
const INDEX_CONFIG = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.splitIndex=false",
  "-c",
  "splitIndex.sharedIndexExpire=never",
  "-c",
  "sparse.expectFilesOutsideOfPatterns=false",
  "-c",
  "index.sparse=false",
  "-c",
  "core.ignorestat=false",
  // safecrlf=true refuses LF files under CRLF conversion; capture them as Git's default does.
  "-c",
  "core.safecrlf=false",
];

const BASE_ENV = { GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" } as const;

const COMMIT_ENV = {
  ...BASE_ENV,
  GIT_AUTHOR_NAME: "Paseo",
  GIT_AUTHOR_EMAIL: "checkpoints@paseo.invalid",
  GIT_COMMITTER_NAME: "Paseo",
  GIT_COMMITTER_EMAIL: "checkpoints@paseo.invalid",
} as const;

export interface CheckpointRepository {
  root: string;
  commonDir: string;
  /** Null on an unborn branch. */
  head: string | null;
}

interface ScratchMeta {
  head: string | null;
  fingerprint: string;
  tree: string;
}

function git(args: string[], cwd: string, options: { input?: string; index?: string } = {}) {
  return captureGit(args, {
    cwd,
    input: options.input,
    envOverlay: options.index ? { ...COMMIT_ENV, GIT_INDEX_FILE: options.index } : COMMIT_ENV,
  });
}

/**
 * The checkout `cwd` belongs to, or null when it is not inside a git worktree. `forRequest` runs
 * it in the normal lane, for a caller waiting on the answer.
 */
export async function resolveCheckpointRepository(
  cwd: string,
  options: { forRequest?: boolean } = {},
): Promise<CheckpointRepository | null> {
  const runGit: RunGitCommand = options.forRequest ? requestGit : captureGit;
  const located = await runGit(
    ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"],
    { cwd, envOverlay: BASE_ENV, acceptExitCodes: [0, 128] },
  ).catch(() => null);
  if (!located || located.exitCode !== 0) return null;
  const [root, commonDir] = located.stdout.trim().split("\n");
  if (!root || !commonDir) return null;
  const head = await runGit(["rev-parse", "--verify", "-q", "HEAD^{commit}"], {
    cwd: root,
    envOverlay: BASE_ENV,
    acceptExitCodes: [0, 1],
  });
  return { root, commonDir, head: head.stdout.trim() || null };
}

/** Holds every scope's kept index; it lives in the common dir, outside every worktree. */
export function scratchRoot(commonDir: string): string {
  return join(commonDir, SCRATCH_DIRECTORY);
}

export function scratchDirectory(
  repo: Pick<CheckpointRepository, "root" | "commonDir">,
  scope: string,
): string {
  const id = createHash("sha256").update(`${scope}\0${repo.root}`).digest("hex").slice(0, 16);
  return join(scratchRoot(repo.commonDir), id);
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

/** What decides the blob `git add` records for a file whose stat is unchanged. */
async function readFingerprint(repo: CheckpointRepository): Promise<string> {
  const config = await captureGit(
    [
      "config",
      "-z",
      "--get-regexp",
      "^(core\\.(autocrlf|eol|filemode|symlinks|ignorecase|precomposeunicode|excludesfile|attributesfile|checkstat|trustctime)|filter\\..*)$",
    ],
    { cwd: repo.root, envOverlay: BASE_ENV, acceptExitCodes: [0, 1] },
  );
  const files = ["info/exclude", "info/attributes"].map((file) => join(repo.commonDir, file));
  const stats = await Promise.all(
    files.map((file) =>
      stat(file).then(
        (info) => `${info.mtimeMs}:${info.size}`,
        () => "-",
      ),
    ),
  );
  return `${config.stdout}\0${stats.join("\0")}`;
}

// Git re-reads a file whose stat matches its entry only when the entry is not older than the index
// file ("racy git"), so the copy keeps the source's mtime, rounded down to the second.
async function seedIndex(repo: CheckpointRepository, index: string): Promise<void> {
  const located = await git(
    ["rev-parse", "--path-format=absolute", "--git-path", "index"],
    repo.root,
  );
  const source = located.stdout.trim();
  const copied = await stat(source).then(
    async ({ atime, mtimeMs }) => {
      await copyFile(source, index);
      await utimes(index, atime, Math.floor(mtimeMs / 1000));
      return true;
    },
    () => false,
  );
  await resetIndexToHead(repo, index, copied);
}

/**
 * Makes the index HEAD. `--reset` keeps stat data where contents match, like `-m`, but drops the
 * unmerged entries a merge or rebase conflict leaves in a copied index instead of refusing them.
 */
async function resetIndexToHead(repo: CheckpointRepository, index: string, keepStat: boolean) {
  const args = repo.head
    ? ["read-tree", ...(keepStat ? ["--reset"] : []), repo.head]
    : ["read-tree", "--empty"];
  await git([...INDEX_CONFIG, ...args], repo.root, { index });
}

/**
 * Moves the kept index to `index`, or seeds a fresh one. Returns the tree the kept index held when
 * it is reused as it is, so the caller can check that its ignore rules still hold.
 */
async function claimIndex(input: {
  repo: CheckpointRepository;
  directory: string;
  index: string;
  fingerprint: string;
}): Promise<string | null> {
  const { repo, directory, index, fingerprint } = input;
  const metaFile = join(directory, "meta.json");
  const meta = await readFile(metaFile, "utf8").then(
    (raw): ScratchMeta => JSON.parse(raw),
    () => null,
  );
  // Claimed before use: a capture that fails from here on leaves nothing to trust.
  await rm(metaFile, { force: true });
  const claimed =
    meta !== null &&
    meta.fingerprint === fingerprint &&
    (await rename(join(directory, "index"), index).then(
      () => true,
      () => false,
    ));
  if (!claimed) {
    await seedIndex(repo, index);
    return null;
  }
  if (meta.head === repo.head) return meta.tree;
  // HEAD moved: reset to it, keeping stat data for every file whose contents still match.
  await resetIndexToHead(repo, index, true);
  return null;
}

/** New untracked files past the size cap; files the index already holds were hashed before. */
async function findOversizedUntracked(repo: CheckpointRepository, index: string) {
  const listed = await git(
    [...INDEX_CONFIG, "ls-files", "-z", "--others", "--exclude-standard"],
    repo.root,
    { index },
  );
  const paths = listed.stdout.split("\0").filter(Boolean);
  const oversized: string[] = [];
  for (let start = 0; start < paths.length; start += STAT_BATCH) {
    const batch = paths.slice(start, start + STAT_BATCH);
    const sizes = await Promise.all(
      batch.map((path) =>
        stat(join(repo.root, path)).then(
          (info) => info.size,
          () => 0,
        ),
      ),
    );
    batch.forEach((path, offset) => {
      if (sizes[offset]! > MAX_CAPTURED_FILE_BYTES) oversized.push(path);
    });
  }
  return oversized;
}

interface StagedTree {
  tree: string;
  skipped: string[];
}

async function stageWorktree(repo: CheckpointRepository, index: string): Promise<StagedTree> {
  const skipped = await findOversizedUntracked(repo, index);
  const pathspecs = [".", ...skipped.map((path) => `:(exclude,literal)${path}`)];
  await git(
    [...INDEX_CONFIG, "add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"],
    repo.root,
    { index, input: `${pathspecs.join("\0")}\0` },
  );
  const tree = await git([...INDEX_CONFIG, "write-tree"], repo.root, { index });
  return { tree: tree.stdout.trim(), skipped };
}

/** A kept index still holds paths an edited .gitignore now excludes; a rebuilt one would not. */
async function ignoreRulesChanged(
  repo: CheckpointRepository,
  previousTree: string,
  tree: string,
): Promise<boolean> {
  const changed = await git(
    [
      "diff-tree",
      "-r",
      "--name-only",
      "--no-renames",
      previousTree,
      tree,
      "--",
      ":(glob)**/.gitignore",
      ":(glob)**/.gitattributes",
    ],
    repo.root,
  ).catch(() => null);
  // The previous tree is gone once its checkpoint was pruned and collected; rebuild then.
  return changed === null || changed.stdout.length > 0;
}

async function commitTree(repo: CheckpointRepository, tree: string, parents: string[]) {
  const parentArgs = parents.flatMap((parent) => ["-p", parent]);
  const commit = await git(
    ["commit-tree", "--no-gpg-sign", tree, ...parentArgs, "-m", "paseo checkpoint"],
    repo.root,
  );
  return commit.stdout.trim();
}

export interface CapturedCheckpoint {
  commit: string;
  /** Untracked files left out for exceeding MAX_CAPTURED_FILE_BYTES. */
  skipped: string[];
}

/**
 * Commits the worktree to `ref`. Writing the ref is the last step, so a capture that throws has
 * written no ref.
 */
export async function captureCheckpoint(input: {
  repo: CheckpointRepository;
  scope: string;
  ref: string;
}): Promise<CapturedCheckpoint> {
  const { repo, scope, ref } = input;
  const directory = scratchDirectory(repo, scope);
  await mkdir(directory, { recursive: true });
  const index = join(directory, `index.${randomUUID()}`);
  try {
    const fingerprint = await readFingerprint(repo);
    const previousTree = await claimIndex({ repo, directory, index, fingerprint });
    let staged = await stageWorktree(repo, index);
    if (previousTree !== null && (await ignoreRulesChanged(repo, previousTree, staged.tree))) {
      await rm(index, { force: true });
      await seedIndex(repo, index);
      staged = await stageWorktree(repo, index);
    }
    const commit = await commitTree(repo, staged.tree, repo.head ? [repo.head] : []);
    await rename(index, join(directory, "index"));
    const meta: ScratchMeta = { head: repo.head, fingerprint, tree: staged.tree };
    await writeFile(join(directory, "meta.json"), JSON.stringify(meta));
    await git(["update-ref", ref, commit], repo.root);
    return { commit, skipped: staged.skipped };
  } finally {
    await rm(index, { force: true });
  }
}

interface HeadMove {
  to: string;
  at: number;
  reason: string;
}

interface HeadSwitch {
  from: string;
  to: string;
}

async function readHeadMoves(repo: CheckpointRepository): Promise<HeadMove[]> {
  const log = await git(
    [
      "-c",
      "log.showSignature=false",
      "log",
      "--walk-reflogs",
      `-n${REFLOG_SCAN_LIMIT}`,
      "--date=unix",
      "--format=%H %gd %gs",
      "HEAD",
      "--",
    ],
    repo.root,
  );
  return log.stdout.split("\n").flatMap((line) => {
    const match = /^([0-9a-f]+) HEAD@\{(\d+)\} (.*)$/.exec(line);
    return match ? [{ to: match[1]!, at: Number(match[2]), reason: match[3]! }] : [];
  });
}

/**
 * Switching branches rewrites files the agent never wrote. When HEAD's reflog shows a checkout
 * since the turn started, commits the start checkpoint with each switch's file changes applied,
 * parented on the commit the switch landed on, so the turn's diff shows only the agent's edits.
 * Returns that commit, or null when no switch happened.
 */
export async function landBranchSwitches(input: {
  repo: CheckpointRepository;
  startCommit: string;
  startHead: string | null;
  startedAt: Date;
  ref: string;
}): Promise<string | null> {
  const { repo, startCommit, startHead, ref } = input;
  if (!repo.head || repo.head === startHead) return null;
  const since = Math.floor(input.startedAt.getTime() / 1000);
  const moves = await readHeadMoves(repo);
  const switches: HeadSwitch[] = [];
  for (const [index, move] of moves.entries()) {
    // HEAD stood at startHead when the turn began: anything older is not the turn's, even within
    // the same second.
    if (move.to === startHead || move.at < since) break;
    const from = moves[index + 1]?.to;
    if (!move.reason.startsWith("checkout: moving from ")) continue;
    if (from && from !== move.to) switches.unshift({ from, to: move.to });
  }
  const landedOn = switches.at(-1)?.to;
  if (!landedOn) return null;

  // Under the scratch root, so a sweep removes it if the daemon dies mid-way.
  await mkdir(scratchRoot(repo.commonDir), { recursive: true });
  const index = join(scratchRoot(repo.commonDir), `switch-${randomUUID()}`);
  try {
    await git([...INDEX_CONFIG, "read-tree", startCommit], repo.root, { index });
    for (const { from, to } of switches) {
      const changes = await git(["diff-tree", "-z", "-r", "--no-renames", from, to], repo.root);
      const fields = changes.stdout.split("\0");
      const entries: string[] = [];
      for (let field = 0; field + 1 < fields.length; field += 2) {
        const [oldMode, newMode = "", , newOid = ""] = fields[field]!.slice(1).split(" ");
        // A switch leaves a submodule's own checkout where it was.
        if (oldMode === "160000" || newMode === "160000") continue;
        entries.push(`${newMode} ${newOid}\t${fields[field + 1]}\0`);
      }
      if (entries.length === 0) continue;
      await git([...INDEX_CONFIG, "update-index", "-z", "--index-info"], repo.root, {
        index,
        input: entries.join(""),
      });
    }
    const tree = await git([...INDEX_CONFIG, "write-tree"], repo.root, { index });
    const commit = await commitTree(repo, tree.stdout.trim(), [landedOn, startCommit]);
    await git(["update-ref", ref, commit], repo.root);
    return commit;
  } finally {
    await rm(index, { force: true });
  }
}

/** Every checkpoint ref in the repository at `commonDir`. */
export async function listCheckpointRefs(commonDir: string): Promise<string[]> {
  const refs = await cleanupGit(
    ["--git-dir", commonDir, "for-each-ref", "--format=%(refname)", "refs/paseo/checkpoints/"],
    { cwd: commonDir, envOverlay: BASE_ENV },
  );
  return refs.stdout.split("\n").filter(Boolean);
}

/** Deletes checkpoint refs through the common dir, which outlives a removed worktree. */
export async function deleteCheckpointRefs(commonDir: string, refs: string[]): Promise<void> {
  if (refs.length === 0) return;
  await cleanupGit(["--git-dir", commonDir, "update-ref", "--stdin"], {
    cwd: commonDir,
    input: refs.map((ref) => `delete ${ref}\n`).join(""),
    envOverlay: BASE_ENV,
  });
}
