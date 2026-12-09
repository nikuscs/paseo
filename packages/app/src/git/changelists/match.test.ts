import { describe, expect, it } from "vitest";
import type { CheckoutChangelistsSnapshot } from "@getpaseo/protocol/messages";
import { matchChangelistPattern, partitionFilesByChangelist } from "./match";

describe("changelist pattern matching", () => {
  it("matches exact files, Next.js bracket routes, folders, and globs", () => {
    expect(matchChangelistPattern("src/local.ts", "src/local.ts")).toBe(true);
    expect(matchChangelistPattern("app/[id]/page.tsx", "app/[id]/page.tsx")).toBe(true);
    expect(matchChangelistPattern("local-debug/a/b.ts", "local-debug/")).toBe(true);
    expect(matchChangelistPattern("packages/app/foo.local.env", "*.local.env")).toBe(true);
    expect(matchChangelistPattern("packages/app/sub/debug.ts", "packages/**/debug.ts")).toBe(true);
    expect(matchChangelistPattern("src/other.ts", "src/local.ts")).toBe(false);
    // Invalid regex character range in literal filename must never throw
    expect(matchChangelistPattern("app/[z-a]/page.tsx", "app/[z-a]/page.tsx")).toBe(true);
    expect(matchChangelistPattern("app/other/page.tsx", "app/[z-a]/page.tsx")).toBe(false);
  });

  it("partitions changed files into visible and per-changelist hidden buckets", () => {
    const snapshot: CheckoutChangelistsSnapshot = {
      repoKeys: ["github.com/example/demo"],
      primaryRepoKey: "github.com/example/demo",
      branches: ["main"],
      localPathKey: "~/projects/demo",
      lists: [
        { id: "default", name: "Default", locked: true },
        { id: "wip", name: "WIP", locked: true },
      ],
      entries: [
        {
          pattern: "local.env",
          list: "default",
          locked: true,
          scopeKind: "branch",
          scopeKey: "main",
          repoKey: "github.com/example/demo",
          scopeLabel: "branch: main",
        },
        {
          pattern: "src/debug/",
          list: "wip",
          locked: true,
          scopeKind: "branch",
          scopeKey: "main",
          repoKey: "github.com/example/demo",
          scopeLabel: "branch: main",
        },
      ],
    };

    const files = [
      { path: "src/app.ts" },
      { path: "local.env" },
      { path: "src/debug/hack.ts" },
      { path: "README.md" },
    ];

    const res = partitionFilesByChangelist(files, snapshot);
    expect(res.visibleFiles.map((f) => f.path)).toEqual(["src/app.ts", "README.md"]);
    expect(res.hiddenFiles.map((f) => f.path)).toEqual(["local.env", "src/debug/hack.ts"]);
    expect(res.hiddenByListId.get("default")?.map((f) => f.path)).toEqual(["local.env"]);
    expect(res.hiddenByListId.get("wip")?.map((f) => f.path)).toEqual(["src/debug/hack.ts"]);
  });
});
