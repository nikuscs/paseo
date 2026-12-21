import { execFileSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitChanges } from "../../utils/checkout-git.js";
import { createTempDirSync, removeTempDirSync } from "../../test-utils/temp-dir.js";
import {
  checkGitExcludeAvailable,
  filterChangelistsFromIndex,
  getCheckoutChangelists,
  pruneLocalChangelistsForPath,
  updateCheckoutChangelists,
} from "./changelists.js";

describe("checkout changelists helper", () => {
  let tempDir: string;
  let repoDir: string;
  let prevConfig: string | undefined;
  let prevBin: string | undefined;

  beforeEach(() => {
    tempDir = createTempDirSync("paseo-changelists-", { cleanup: "manual" });
    repoDir = join(tempDir, "repo");
    prevConfig = process.env.GIT_EXCLUDE_CONFIG;
    prevBin = process.env.PASEO_GIT_EXCLUDE_BIN;
    process.env.GIT_EXCLUDE_CONFIG = join(tempDir, "excludes.json");

    execFileSync("git", ["init", "-q", "-b", "main", repoDir]);
    execFileSync("git", ["-C", repoDir, "config", "user.name", "Test"]);
    execFileSync("git", ["-C", repoDir, "config", "user.email", "test@example.com"]);
    writeFileSync(join(repoDir, "a.ts"), "export const a = 1;\n");
    writeFileSync(join(repoDir, "b.ts"), "export const b = 2;\n");
    execFileSync("git", ["-C", repoDir, "add", "-A"]);
    execFileSync("git", ["-C", repoDir, "commit", "-q", "-m", "init"]);
  });

  afterEach(() => {
    if (prevConfig === undefined) {
      delete process.env.GIT_EXCLUDE_CONFIG;
    } else {
      process.env.GIT_EXCLUDE_CONFIG = prevConfig;
    }
    if (prevBin === undefined) {
      delete process.env.PASEO_GIT_EXCLUDE_BIN;
    } else {
      process.env.PASEO_GIT_EXCLUDE_BIN = prevBin;
    }
    removeTempDirSync(tempDir);
  });

  it("works against a self-contained helper executable (always runs in CI)", async () => {
    const logPath = join(tempDir, "invocations.log");
    const stubBin = join(tempDir, "stub-git-exclude.sh");
    writeFileSync(
      stubBin,
      `#!/bin/sh
echo "$@" >> "${logPath}"
if [ "$1" = "ls" ] && [ "$2" = "--json" ]; then
  cat <<'JSON'
{"repoKeys":["local/repo"],"primaryRepoKey":"local/repo","branches":["main"],"localPathKey":"~/repo","lists":[{"id":"default","name":"Default","locked":true},{"id":"wip","name":"WIP","locked":true}],"entries":[{"pattern":"a.ts","list":"wip","locked":true,"scopeKind":"branch","scopeKey":"main","repoKey":"local/repo","scopeLabel":"branch: main"}]}
JSON
fi
`,
    );
    chmodSync(stubBin, 0o755);
    process.env.PASEO_GIT_EXCLUDE_BIN = stubBin;

    expect(await checkGitExcludeAvailable()).toBe(true);
    const snap = await getCheckoutChangelists(repoDir);
    expect(snap.lists.map((l) => l.id)).toEqual(["default", "wip"]);
    expect(snap.entries[0]?.pattern).toBe("a.ts");

    await updateCheckoutChangelists(repoDir, {
      kind: "remove_paths",
      paths: ["a.ts"],
      list: "wip",
      scope: "branch",
      branch: "main",
      remote: "local/repo",
    });
    await updateCheckoutChangelists(repoDir, {
      kind: "rescope_paths",
      paths: ["a.ts"],
      fromScope: "branch",
      toScope: "local",
      list: "wip",
      branch: "main",
      remote: "local/repo",
    });
    await filterChangelistsFromIndex(repoDir);
    await pruneLocalChangelistsForPath(repoDir);

    const log = readFileSync(logPath, "utf8");
    expect(log).toContain("rm --list=wip --branch=main --remote=local/repo -- a.ts");
    expect(log).toContain(
      "rescope --from=branch --to=local --list=wip --branch=main --remote=local/repo -- a.ts",
    );
    expect(log).toContain("filter-index --all-lists --quiet");
    expect(log).toContain(`prune-local --quiet -- ${repoDir}`);
  });

  it("manages named changelists and skips hidden changelist files on commitChanges when helper is installed", async () => {
    delete process.env.PASEO_GIT_EXCLUDE_BIN;
    if (!(await checkGitExcludeAvailable())) {
      return;
    }

    const initial = await getCheckoutChangelists(repoDir);
    expect(initial.lists).toEqual([{ id: "default", name: "Default", locked: true }]);
    expect(initial.entries).toEqual([]);

    const created = await updateCheckoutChangelists(repoDir, {
      kind: "create_list",
      name: "WIP Auth",
    });
    expect(created.lists.map((l) => l.id)).toEqual(["default", "wip-auth"]);

    const added = await updateCheckoutChangelists(repoDir, {
      kind: "add_paths",
      paths: ["a.ts"],
      list: "wip-auth",
    });
    expect(added.entries.map((e) => `${e.pattern}:${e.list}`)).toEqual(["a.ts:wip-auth"]);

    // Modify both excluded a.ts (locked) and normal b.ts -> commitChanges MUST commit ONLY b.ts!
    writeFileSync(join(repoDir, "a.ts"), "export const a = 999;\n");
    writeFileSync(join(repoDir, "b.ts"), "export const b = 42;\n");
    await commitChanges(repoDir, { message: "commit only visible changes", addAll: true });

    const committed = execFileSync("git", ["-C", repoDir, "show", "--name-only", "--format="], {
      encoding: "utf8",
    }).trim();
    expect(committed).toBe("b.ts");
    expect(readFileSync(join(repoDir, "a.ts"), "utf8")).toBe("export const a = 999;\n");

    // Even unlocked changelist files hidden in Paseo stay out of commitChanges
    await updateCheckoutChangelists(repoDir, {
      kind: "set_locked",
      list: "wip-auth",
      locked: false,
    });
    writeFileSync(join(repoDir, "b.ts"), "export const b = 43;\n");
    await commitChanges(repoDir, { message: "second visible commit", addAll: true });
    const committed2 = execFileSync("git", ["-C", repoDir, "show", "--name-only", "--format="], {
      encoding: "utf8",
    }).trim();
    expect(committed2).toBe("b.ts");

    const renamed = await updateCheckoutChangelists(repoDir, {
      kind: "rename_list",
      list: "wip-auth",
      name: "Auth Experiments",
    });
    expect(renamed.lists.find((l) => l.id === "wip-auth")?.name).toBe("Auth Experiments");

    const deleted = await updateCheckoutChangelists(repoDir, {
      kind: "delete_list",
      list: "wip-auth",
      drop: false,
    });
    expect(deleted.lists.map((l) => l.id)).toEqual(["default"]);
    expect(deleted.entries.find((e) => e.pattern === "a.ts")?.list).toBe("default");

    const rescoped = await updateCheckoutChangelists(repoDir, {
      kind: "rescope_paths",
      paths: ["a.ts"],
      fromScope: "branch",
      toScope: "local",
      list: "default",
    });
    expect(rescoped.entries.find((e) => e.pattern === "a.ts")?.scopeKind).toBe("local");

    await pruneLocalChangelistsForPath(repoDir);
    const afterPrune = await getCheckoutChangelists(repoDir);
    expect(afterPrune.entries).toEqual([]);
  });
});
