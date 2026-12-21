import { describe, expect, it } from "vitest";
import type { ExplorerDirectory, ExplorerEntry } from "@/stores/session-store";
import {
  MAX_AUTO_EXPANDED_DIRECTORY_DEPTH,
  flattenExplorerTree,
  isListedEntryGitIgnored,
  reconcileRestoredExpandedPaths,
  refreshExplorerDirectories,
  restoreExpandedDirectories,
  revealExplorerDirectory,
  revealExplorerEntry,
  setExpandedDirectoryPath,
  applyVisibilityAndRestoreExpandedDirectories,
} from "./tree";

const SHOW_EVERYTHING = { showHiddenFiles: true, showGitIgnoredFiles: true };
const HIDE_GIT_IGNORED = { showHiddenFiles: true, showGitIgnoredFiles: false };

function makeDirectoryEntry(name: string, path: string, ignored?: boolean): ExplorerEntry {
  return {
    name,
    path,
    kind: "directory",
    size: 0,
    modifiedAt: "2026-01-01T00:00:00.000Z",
    ...(ignored ? { ignored } : {}),
  };
}

describe("file explorer tree", () => {
  it("sorts modified time within each entry kind and preserves ties", () => {
    const older = { ...makeDirectoryEntry("a", "a"), kind: "file" as const };
    const newer = { ...older, name: "z", path: "z", modifiedAt: "2026-06-01T10:00:00-02:00" };
    const tie = { ...newer, name: "y", path: "y", modifiedAt: "2026-06-01T12:00:00Z" };
    const folder = makeDirectoryEntry("src", "src");
    const input = {
      directories: new Map([[".", { path: ".", entries: [older, newer, tie, folder] }]]),
      expandedPaths: new Set<string>(),
      visibility: { showHiddenFiles: true, showGitIgnoredFiles: true },
    };
    expect(
      flattenExplorerTree({ ...input, sortOption: "name" }).map(({ entry }) => entry.name),
    ).toEqual(["src", "a", "y", "z"]);
    expect(
      flattenExplorerTree({ ...input, sortOption: "modified" }).map(({ entry }) => entry.name),
    ).toEqual(["src", "z", "y", "a"]);
  });

  it("reuses unchanged rows when expanding a directory and updates them for new listings", () => {
    const directory = makeDirectoryEntry("src", "src");
    const listing = { path: ".", entries: [directory] };
    const childListing = { path: "src", entries: [makeDirectoryEntry("lib", "src/lib")] };
    const input = {
      directories: new Map([
        [".", listing],
        ["src", childListing],
      ]),
      sortOption: "name" as const,
      visibility: { showHiddenFiles: true, showGitIgnoredFiles: true },
    };
    const collapsed = flattenExplorerTree({ ...input, expandedPaths: new Set() });
    const expanded = flattenExplorerTree({ ...input, expandedPaths: new Set(["src"]) });
    expect(expanded).toHaveLength(2);
    expect(expanded[0]).toBe(collapsed[0]);

    const refreshed = { path: ".", entries: [makeDirectoryEntry("test", "test")] };
    const rows = flattenExplorerTree({
      ...input,
      directories: new Map([[".", refreshed]]),
      expandedPaths: new Set(),
    });
    expect(rows[0]?.entry).toBe(refreshed.entries[0]);
  });

  it("flattens a deeply expanded tree without consuming the call stack", () => {
    const depth = 10_000;
    const directories = new Map<string, { path: string; entries: ExplorerEntry[] }>();
    const expandedPaths = new Set<string>(["."]);
    let parentPath = ".";

    for (let index = 1; index <= depth; index += 1) {
      const childPath = `directory-${index}`;
      directories.set(parentPath, {
        path: parentPath,
        entries: [makeDirectoryEntry(childPath, childPath)],
      });
      expandedPaths.add(childPath);
      parentPath = childPath;
    }
    directories.set(parentPath, { path: parentPath, entries: [] });

    const rows = flattenExplorerTree({
      directories,
      expandedPaths,
      sortOption: "name",
      visibility: SHOW_EVERYTHING,
    });

    expect(rows).toHaveLength(depth);
    expect(rows[0]).toEqual({
      entry: makeDirectoryEntry("directory-1", "directory-1"),
      depth: 0,
    });
    expect(rows.at(-1)).toEqual({
      entry: makeDirectoryEntry(`directory-${depth}`, `directory-${depth}`),
      depth: depth - 1,
    });
  });

  it("flattens a large expanded directory without spreading its rows into the parent", () => {
    const fileCount = 150_000;
    const files = Array.from(
      { length: fileCount },
      (_, index): ExplorerEntry => ({
        name: `file-${index.toString().padStart(6, "0")}`,
        path: `generated/file-${index}`,
        kind: "file",
        size: index,
        modifiedAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    const child = makeDirectoryEntry("generated", "generated");
    const directories = new Map([
      [".", { path: ".", entries: [child] }],
      ["generated", { path: "generated", entries: files }],
    ]);

    const rows = flattenExplorerTree({
      directories,
      expandedPaths: new Set([".", "generated"]),
      sortOption: "name",
      visibility: SHOW_EVERYTHING,
    });

    expect(rows).toHaveLength(fileCount + 1);
    expect(rows[0]).toEqual({ entry: child, depth: 0 });
    expect(rows.at(-1)).toEqual({ entry: files[fileCount - 1], depth: 1 });
  });

  it("restores five rendered directory levels rather than counting path segments", async () => {
    const paths = [
      "generated/cache/level-1",
      "generated/cache/level-1/level-2",
      "generated/cache/level-1/level-2/level-3",
      "generated/cache/level-1/level-2/level-3/level-4",
      "generated/cache/level-1/level-2/level-3/level-4/level-5",
      "generated/cache/level-1/level-2/level-3/level-4/level-5/level-6",
    ];
    const directories = new Map<string, { path: string; entries: ExplorerEntry[] }>();
    const rootDirectory = {
      path: ".",
      entries: [makeDirectoryEntry("level-1", paths[0])],
    };
    directories.set(".", rootDirectory);
    for (let index = 0; index < paths.length - 1; index += 1) {
      directories.set(paths[index], {
        path: paths[index],
        entries: [makeDirectoryEntry(`level-${index + 2}`, paths[index + 1])],
      });
    }

    const requestedPaths: string[] = [];
    const expandedPaths = await restoreExpandedDirectories({
      rootDirectory,
      persistedExpandedPaths: new Set(paths),
      visibility: SHOW_EVERYTHING,
      requestDirectoryListing: async (path) => {
        requestedPaths.push(path);
        return directories.get(path) ?? null;
      },
    });

    expect(MAX_AUTO_EXPANDED_DIRECTORY_DEPTH).toBe(5);
    expect(requestedPaths).toEqual(paths.slice(0, 5));
    expect(expandedPaths).toEqual([".", ...paths.slice(0, 5)]);
  });

  it("does not restore persisted descendants beneath a collapsed rendered directory", async () => {
    const rootDirectory = {
      path: ".",
      entries: [makeDirectoryEntry("parent", "parent")],
    };
    const requestedPaths: string[] = [];

    const expandedPaths = await restoreExpandedDirectories({
      rootDirectory,
      persistedExpandedPaths: new Set(["parent/child", "parent/child/grandchild"]),
      visibility: SHOW_EVERYTHING,
      requestDirectoryListing: async (path) => {
        requestedPaths.push(path);
        return null;
      },
    });

    expect(requestedPaths).toEqual([]);
    expect(expandedPaths).toEqual(["."]);
  });

  it("preserves expansion changes made while persisted directories are restoring", () => {
    const paths = reconcileRestoredExpandedPaths({
      persistedExpandedPaths: new Set([".", "parent", "parent/child"]),
      currentExpandedPaths: new Set([".", "parent/child", "manual"]),
      restoredExpandedPaths: [".", "parent"],
    });

    expect(paths).toEqual([".", "manual"]);
  });

  it("applies a directory click to the latest restored expansion paths", () => {
    const expanded = setExpandedDirectoryPath({
      currentExpandedPaths: [".", "restored"],
      directoryPath: "manual",
      expanded: true,
    });
    const collapsed = setExpandedDirectoryPath({
      currentExpandedPaths: expanded,
      directoryPath: "manual",
      expanded: false,
    });

    expect(expanded).toEqual([".", "restored", "manual"]);
    expect(collapsed).toEqual([".", "restored"]);
  });

  it("shows hidden files before waiting for expanded directories to restore", async () => {
    const rootDirectory = {
      path: ".",
      entries: [makeDirectoryEntry(".hidden", ".hidden")],
    };
    let resolveDirectory!: (directory: { path: string; entries: ExplorerEntry[] }) => void;
    const directoryListing = new Promise<{ path: string; entries: ExplorerEntry[] }>((resolve) => {
      resolveDirectory = resolve;
    });
    let hiddenFilesAreShown = false;

    const restoration = applyVisibilityAndRestoreExpandedDirectories({
      rootDirectory,
      persistedExpandedPaths: new Set([".hidden"]),
      visibility: SHOW_EVERYTHING,
      applyVisibility: () => {
        hiddenFilesAreShown = true;
      },
      requestDirectoryListing: () => directoryListing,
    });

    expect(hiddenFilesAreShown).toBe(true);
    resolveDirectory({ path: ".hidden", entries: [] });
    await expect(restoration).resolves.toEqual([".", ".hidden"]);
  });

  it("leaves git-ignored folders out of the tree while they are hidden", () => {
    const directories = new Map<string, ExplorerDirectory>([
      [
        ".",
        {
          path: ".",
          entries: [makeDirectoryEntry("src", "src"), makeDirectoryEntry("dist", "dist", true)],
        },
      ],
    ]);
    const rowPaths = (visibility: typeof SHOW_EVERYTHING) =>
      flattenExplorerTree({
        directories,
        expandedPaths: new Set(["."]),
        sortOption: "name",
        visibility,
      }).map((row) => row.entry.path);

    expect(rowPaths(HIDE_GIT_IGNORED)).toEqual(["src"]);
    expect(rowPaths(SHOW_EVERYTHING)).toEqual(["dist", "src"]);
  });

  it("keeps a hidden git-ignored folder expanded without listing it", async () => {
    const rootDirectory = {
      path: ".",
      entries: [makeDirectoryEntry("src", "src"), makeDirectoryEntry("dist", "dist", true)],
    };
    const requestedPaths: string[] = [];

    const expandedPaths = await restoreExpandedDirectories({
      rootDirectory,
      persistedExpandedPaths: new Set([".", "src", "dist", "dist/assets"]),
      visibility: HIDE_GIT_IGNORED,
      requestDirectoryListing: async (path) => {
        requestedPaths.push(path);
        return { path, entries: [] };
      },
    });

    expect(requestedPaths).toEqual(["src"]);
    expect(expandedPaths).toEqual([".", "dist", "dist/assets", "src"]);
  });

  it("keeps hidden folders expanded wherever they sit while hidden files are off", async () => {
    const deepParent = "a/b/c/d/e";
    const rootDirectory = {
      path: ".",
      entries: [
        makeDirectoryEntry(".github", ".github"),
        makeDirectoryEntry("collapsed", "collapsed"),
        makeDirectoryEntry("a", "a"),
      ],
    };
    const requestedPaths: string[] = [];

    const expandedPaths = await restoreExpandedDirectories({
      rootDirectory,
      persistedExpandedPaths: new Set([
        ".",
        ".github",
        "collapsed/.cache",
        "a",
        `${deepParent}/.hidden`,
      ]),
      visibility: { showHiddenFiles: false, showGitIgnoredFiles: true },
      requestDirectoryListing: async (path) => {
        requestedPaths.push(path);
        return { path, entries: [] };
      },
    });

    expect(requestedPaths).toEqual(["a"]);
    expect(expandedPaths).toEqual([
      ".",
      ".github",
      "a",
      "collapsed/.cache",
      `${deepParent}/.hidden`,
    ]);
  });

  it("lists the expanded git-ignored folders once they are shown", async () => {
    const rootDirectory = {
      path: ".",
      entries: [makeDirectoryEntry("dist", "dist", true)],
    };
    const requestedPaths: string[] = [];
    let ignoredFilesAreShown = false;

    const expandedPaths = await applyVisibilityAndRestoreExpandedDirectories({
      rootDirectory,
      persistedExpandedPaths: new Set([".", "dist"]),
      visibility: SHOW_EVERYTHING,
      applyVisibility: () => {
        ignoredFilesAreShown = true;
      },
      requestDirectoryListing: async (path) => {
        requestedPaths.push(path);
        return { path, entries: [] };
      },
    });

    expect(ignoredFilesAreShown).toBe(true);
    expect(requestedPaths).toEqual(["dist"]);
    expect(expandedPaths).toEqual([".", "dist"]);
  });
});

describe("refreshExplorerDirectories", () => {
  function makeListing(path: string, names: string[]): ExplorerDirectory {
    return {
      path,
      entries: names.map((name) => ({
        name,
        path: path === "." ? name : `${path}/${name}`,
        kind: "file" as const,
        size: 0,
        modifiedAt: "2026-01-01T00:00:00.000Z",
      })),
    };
  }

  function createExplorer(disk: Record<string, string[]>, cached: Record<string, string[]>) {
    const directories = new Map(
      Object.entries(cached).map(([path, names]) => [path, makeListing(path, names)]),
    );
    return {
      directories,
      requestDirectoryListing: async (path: string) => {
        const listing = makeListing(path, disk[path] ?? []);
        directories.set(path, listing);
        return listing;
      },
      invalidateDirectoryListings: (retainedPaths: readonly string[]) => {
        const retained = new Set(retainedPaths);
        for (const path of directories.keys()) if (!retained.has(path)) directories.delete(path);
      },
    };
  }

  it("does not keep a stale listing for a collapsed folder", async () => {
    // docs/ was expanded and collapsed earlier, then NEW.md was created in it.
    const explorer = createExplorer(
      { ".": ["docs"], docs: ["README.md", "NEW.md"] },
      { ".": ["docs"], docs: ["README.md"] },
    );

    await refreshExplorerDirectories({
      hasWorkspaceScope: true,
      expandedPaths: new Set(["."]),
      directories: explorer.directories,
      visibility: { showHiddenFiles: false, showGitIgnoredFiles: true },
      requestDirectoryListing: explorer.requestDirectoryListing,
      invalidateDirectoryListings: explorer.invalidateDirectoryListings,
    });

    // Expanding docs/ only fetches when it has no cached listing.
    expect(explorer.directories.has("docs")).toBe(false);
    expect(explorer.directories.get(".")?.entries.map((entry) => entry.name)).toEqual(["docs"]);
  });

  it("refreshes expanded folders and keeps their listings", async () => {
    const explorer = createExplorer(
      { ".": ["src"], src: ["a.ts", "b.ts"] },
      { ".": ["src"], src: ["a.ts"] },
    );

    await refreshExplorerDirectories({
      hasWorkspaceScope: true,
      expandedPaths: new Set([".", "src"]),
      directories: explorer.directories,
      visibility: { showHiddenFiles: false, showGitIgnoredFiles: true },
      requestDirectoryListing: explorer.requestDirectoryListing,
      invalidateDirectoryListings: explorer.invalidateDirectoryListings,
    });

    expect(explorer.directories.get("src")?.entries.map((entry) => entry.name)).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });
});

describe("a created or renamed entry with an ignored name", () => {
  const listing: ExplorerDirectory = {
    path: ".",
    entries: [makeDirectoryEntry("tmp", "tmp", true), makeDirectoryEntry("src", "src")],
  };

  it("is found ignored in its parent's listing", () => {
    expect(isListedEntryGitIgnored(listing, "tmp")).toBe(true);
  });

  it("is not ignored when Git does not ignore it or the listing failed", () => {
    expect(isListedEntryGitIgnored(listing, "src")).toBe(false);
    expect(isListedEntryGitIgnored(listing, "missing")).toBe(false);
    expect(isListedEntryGitIgnored(null, "tmp")).toBe(false);
  });
});

describe("refreshing with git-ignored folders hidden", () => {
  async function refreshedPaths(showGitIgnoredFiles: boolean): Promise<string[]> {
    const directories = new Map<string, ExplorerDirectory>([
      [
        ".",
        {
          path: ".",
          entries: [makeDirectoryEntry("src", "src"), makeDirectoryEntry("dist", "dist", true)],
        },
      ],
      ["src", { path: "src", entries: [makeDirectoryEntry("gen", "src/gen", true)] }],
      ["dist", { path: "dist", entries: [makeDirectoryEntry("assets", "dist/assets", true)] }],
    ]);
    const listed: string[] = [];
    await refreshExplorerDirectories({
      hasWorkspaceScope: true,
      expandedPaths: new Set([".", "src", "src/gen", "dist", "dist/assets"]),
      directories,
      visibility: { showHiddenFiles: true, showGitIgnoredFiles },
      requestDirectoryListing: async (path) => {
        listed.push(path);
        return null;
      },
      invalidateDirectoryListings: () => {},
    });
    return listed.sort();
  }

  it("re-lists only the expanded folders the tree shows", async () => {
    await expect(refreshedPaths(false)).resolves.toEqual([".", "src"]);
  });

  it("re-lists every expanded folder once git-ignored files are shown", async () => {
    await expect(refreshedPaths(true)).resolves.toEqual([
      ".",
      "dist",
      "dist/assets",
      "src",
      "src/gen",
    ]);
  });
});

describe("revealing a file in the tree", () => {
  function createTree(listings: Record<string, string[]>, ignoredPaths: string[] = []) {
    const listed: string[] = [];
    const expanded: string[] = [];
    let hiddenFilesShown = false;
    let gitIgnoredFilesShown = false;
    const host = {
      requestDirectoryListing: async (path: string) => {
        listed.push(path);
        const children = listings[path];
        if (!children) return null;
        return {
          path,
          entries: children.map((child) =>
            makeDirectoryEntry(child.split("/").pop()!, child, ignoredPaths.includes(child)),
          ),
        };
      },
      expandPaths: (paths: string[]) => expanded.push(...paths),
      showHiddenFiles: () => {
        hiddenFilesShown = true;
      },
      showGitIgnoredFiles: () => {
        gitIgnoredFilesShown = true;
      },
    };
    return {
      listed,
      expanded,
      hiddenFilesShown: () => hiddenFilesShown,
      gitIgnoredFilesShown: () => gitIgnoredFilesShown,
      reveal: (entryPath: string) => revealExplorerEntry({ ...host, entryPath }),
      revealDirectory: (directoryPath: string) =>
        revealExplorerDirectory({ ...host, directoryPath }),
    };
  }

  it("loads and expands every ancestor of the file", async () => {
    const tree = createTree({
      ".": ["src"],
      src: ["src/data"],
      "src/data": ["src/data/report.csv"],
    });

    await expect(tree.reveal("src/data/report.csv")).resolves.toBe(true);

    expect(tree.listed).toEqual([".", "src", "src/data"]);
    expect(tree.expanded).toEqual([".", "src", "src/data"]);
    expect(tree.hiddenFilesShown()).toBe(false);
  });

  it("turns on git-ignored files to reveal a file inside an ignored folder", async () => {
    const tree = createTree({ ".": ["dist"], dist: ["dist/app.js"] }, ["dist", "dist/app.js"]);

    await expect(tree.reveal("dist/app.js")).resolves.toBe(true);

    expect(tree.gitIgnoredFilesShown()).toBe(true);
    expect(tree.expanded).toEqual([".", "dist"]);
  });

  it("turns on git-ignored files to reveal an ignored file", async () => {
    const tree = createTree({ ".": ["debug.log"] }, ["debug.log"]);

    await expect(tree.reveal("debug.log")).resolves.toBe(true);

    expect(tree.gitIgnoredFilesShown()).toBe(true);
  });

  it("leaves git-ignored files alone when revealing a tracked file", async () => {
    const tree = createTree({ ".": ["src"], src: ["src/a.ts"] });

    await expect(tree.reveal("src/a.ts")).resolves.toBe(true);

    expect(tree.gitIgnoredFilesShown()).toBe(false);
  });

  it("turns on hidden files to reveal a dotfile", async () => {
    const tree = createTree({ ".": [".env"] });

    await expect(tree.reveal(".env")).resolves.toBe(true);

    expect(tree.hiddenFilesShown()).toBe(true);
  });

  it("lists a directory and its ancestors once each, and says whether it is there", async () => {
    const tree = createTree({
      ".": ["src"],
      src: ["src/data"],
      "src/data": ["src/data/report.csv"],
    });

    await expect(tree.revealDirectory("src/data")).resolves.toBe(true);

    expect(tree.listed).toEqual([".", "src", "src/data"]);
    expect(tree.expanded).toEqual([".", "src", "src/data"]);
    await expect(tree.revealDirectory("src/gone")).resolves.toBe(false);
  });

  it("reports a file that is no longer there", async () => {
    const tree = createTree({ ".": ["src"], src: [] });

    await expect(tree.reveal("src/gone.csv")).resolves.toBe(false);
    await expect(tree.reveal("missing/gone.csv")).resolves.toBe(false);
  });
});
