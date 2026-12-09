import { execFile } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type CheckoutChangelistAction,
  type CheckoutChangelistsSnapshot,
  CheckoutChangelistsSnapshotSchema,
} from "@getpaseo/protocol/messages";
import { requireGitWorktreeRoot } from "../../utils/checkout-git.js";

const execFileAsync = promisify(execFile);
const GIT_EXCLUDE_TIMEOUT_MS = 15_000;

let cachedAvailable = false;

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolveGitExcludeBin(): Promise<string | null> {
  const override = process.env.PASEO_GIT_EXCLUDE_BIN?.trim();
  if (override) {
    return (await fileExists(override)) ? override : null;
  }
  const defaultPath = join(homedir(), ".git-exclude", "git-exclude.ts");
  return (await fileExists(defaultPath)) ? defaultPath : null;
}

async function resolveBunExecutable(): Promise<string | null> {
  const pathDirs = (process.env.PATH ?? "").split(":").filter(Boolean);
  const candidates = [
    join(homedir(), ".bun", "bin", "bun"),
    "/opt/homebrew/bin/bun",
    "/usr/local/bin/bun",
    ...pathDirs.map((dir) => join(dir, "bun")),
  ];
  for (const candidate of candidates) {
    if (await isExecutable(candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function checkGitExcludeAvailable(): Promise<boolean> {
  const bin = await resolveGitExcludeBin();
  if (!bin) {
    cachedAvailable = false;
    return false;
  }
  if (bin.endsWith(".ts")) {
    const bunBin = await resolveBunExecutable();
    cachedAvailable = bunBin !== null;
    return cachedAvailable;
  }
  cachedAvailable = await isExecutable(bin);
  return cachedAvailable;
}

/** Returns the last asynchronously probed availability (refreshed at daemon startup). */
export function isGitExcludeAvailable(): boolean {
  return cachedAvailable;
}

void checkGitExcludeAvailable();

function buildHelperEnv(): NodeJS.ProcessEnv {
  const extraPaths = [join(homedir(), ".bun", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  const currentPath = process.env.PATH ?? "";
  const combinedPath = [...extraPaths, currentPath].filter(Boolean).join(":");
  return {
    ...process.env,
    PATH: combinedPath,
  };
}

async function runGitExclude(cwd: string, args: string[]): Promise<string> {
  const bin = await resolveGitExcludeBin();
  if (!bin) {
    throw new Error(
      "git-exclude helper is not installed on this host (~/.git-exclude/git-exclude.ts)",
    );
  }

  let command = bin;
  let fullArgs = args;
  if (bin.endsWith(".ts")) {
    const bunBin = await resolveBunExecutable();
    if (!bunBin) {
      throw new Error("bun runtime is required to run git-exclude.ts on this host");
    }
    command = bunBin;
    fullArgs = [bin, ...args];
  }

  try {
    const { stdout } = await execFileAsync(command, fullArgs, {
      cwd,
      env: buildHelperEnv(),
      timeout: GIT_EXCLUDE_TIMEOUT_MS,
      maxBuffer: 4 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    const err = error as { stderr?: string; stdout?: string; message?: string };
    const detail = err.stderr?.trim() || err.stdout?.trim() || err.message || String(error);
    throw new Error(detail, { cause: error });
  }
}

export async function getCheckoutChangelists(cwd: string): Promise<CheckoutChangelistsSnapshot> {
  const worktreeRoot = await requireGitWorktreeRoot(cwd);
  const stdout = await runGitExclude(worktreeRoot, ["ls", "--json"]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw new Error(
      `Failed to parse git-exclude JSON output: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  const result = CheckoutChangelistsSnapshotSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`Invalid git-exclude snapshot: ${result.error.message}`);
  }
  return result.data;
}

/**
 * Unstages every file assigned to any active changelist (locked or unlocked) from the Git index
 * before Paseo commits via `git add -A`, so files hidden from Uncommitted are never committed.
 */
export async function filterChangelistsFromIndex(cwd: string): Promise<void> {
  if (!(await checkGitExcludeAvailable())) {
    return;
  }
  const worktreeRoot = await requireGitWorktreeRoot(cwd);
  await runGitExclude(worktreeRoot, ["filter-index", "--all-lists", "--quiet"]);
}

/**
 * Removes worktree/path-scoped (`local`) exclusions for a deleted worktree directory without
 * touching project, branch, global, or changelist definitions.
 */
export async function pruneLocalChangelistsForPath(worktreePath: string): Promise<void> {
  if (!worktreePath || !(await checkGitExcludeAvailable())) {
    return;
  }
  await runGitExclude(homedir(), ["prune-local", "--quiet", "--", worktreePath]);
}

const SCOPE_FLAGS: Record<string, string | undefined> = {
  repo: "--repo",
  local: "--local",
  global: "--global",
  all: "--all",
};

function requirePaths(paths: readonly string[]): void {
  if (paths.length === 0) {
    throw new Error("At least one path is required");
  }
}

function requireName(raw: string): string {
  const name = raw.trim();
  if (!name) {
    throw new Error("Changelist name cannot be empty");
  }
  return name;
}

function buildAddOrRemoveArgs(
  verb: "add" | "rm",
  paths: readonly string[],
  list: string | undefined,
  scope: string | undefined,
  branch: string | undefined,
  remote: string | undefined,
): string[] {
  requirePaths(paths);
  const args: string[] = [verb];
  if (list) {
    args.push(`--list=${list}`);
  }
  const scopeFlag = scope ? SCOPE_FLAGS[scope] : undefined;
  if (scopeFlag) {
    args.push(scopeFlag);
  }
  if (branch && (!scope || scope === "branch")) {
    args.push(`--branch=${branch}`);
  }
  if (remote) {
    args.push(`--remote=${remote}`);
  }
  args.push("--", ...paths);
  return args;
}

function buildUpdateArgs(action: CheckoutChangelistAction): string[] {
  switch (action.kind) {
    case "add_paths":
      return buildAddOrRemoveArgs(
        "add",
        action.paths,
        action.list,
        action.scope,
        undefined,
        action.remote,
      );
    case "remove_paths":
      return buildAddOrRemoveArgs(
        "rm",
        action.paths,
        action.list,
        action.scope ?? "branch",
        action.branch,
        action.remote,
      );
    case "move_paths":
      requirePaths(action.paths);
      return ["move", action.list, ...action.paths];
    case "rescope_paths": {
      requirePaths(action.paths);
      const args = ["rescope", `--from=${action.fromScope}`, `--to=${action.toScope}`];
      if (action.list) {
        args.push(`--list=${action.list}`);
      }
      if (action.branch && (action.fromScope === "branch" || action.toScope === "branch")) {
        args.push(`--branch=${action.branch}`);
      }
      if (action.remote) {
        args.push(`--remote=${action.remote}`);
      }
      args.push("--", ...action.paths);
      return args;
    }
    case "create_list": {
      const name = requireName(action.name);
      return action.locked === false
        ? ["cl", "create", "--unlocked", "--", name]
        : ["cl", "create", "--", name];
    }
    case "rename_list":
      return ["cl", "rename", "--", action.list, requireName(action.name)];
    case "set_locked":
      return ["cl", action.locked ? "lock" : "unlock", "--", action.list];
    case "delete_list":
      return action.drop
        ? ["cl", "delete", "--drop", "--", action.list]
        : ["cl", "delete", "--", action.list];
  }
}

export async function updateCheckoutChangelists(
  cwd: string,
  action: CheckoutChangelistAction,
): Promise<CheckoutChangelistsSnapshot> {
  const worktreeRoot = await requireGitWorktreeRoot(cwd);
  const args = buildUpdateArgs(action);
  await runGitExclude(worktreeRoot, args);
  return getCheckoutChangelists(worktreeRoot);
}
