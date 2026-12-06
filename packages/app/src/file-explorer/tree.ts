import type { ExplorerDirectory, ExplorerEntry } from "@/stores/session-store";
import type { SortOption } from "@/stores/panel-store/state";
import { DIRECTORY_LISTING_INVALIDATED, type DirectoryListingResult } from "./directory-listings";
import {
  filterVisibleExplorerEntries,
  isExplorerEntryVisible,
  isHiddenExplorerPath,
  type ExplorerVisibility,
} from "./visibility";
import { parentExplorerPath } from "@/utils/explorer-paths";

export const MAX_AUTO_EXPANDED_DIRECTORY_DEPTH = 5;

export interface ExplorerTreeRow {
  entry: ExplorerEntry;
  depth: number;
}

interface FlattenExplorerTreeInput {
  directories: ReadonlyMap<string, ExplorerDirectory>;
  expandedPaths: ReadonlySet<string>;
  sortOption: SortOption;
  visibility: ExplorerVisibility;
}

type RestoredExpandedPaths = string[] | typeof DIRECTORY_LISTING_INVALIDATED;

interface RestoreExpandedDirectoriesInput {
  rootDirectory: ExplorerDirectory;
  persistedExpandedPaths: ReadonlySet<string>;
  visibility: ExplorerVisibility;
  requestDirectoryListing: (path: string) => Promise<DirectoryListingResult>;
}

interface ApplyVisibilityAndRestoreExpandedDirectoriesInput extends RestoreExpandedDirectoriesInput {
  /** Switches the store to `visibility`; runs before the newly visible folders are listed. */
  applyVisibility: () => void;
}

interface ReconcileRestoredExpandedPathsInput {
  persistedExpandedPaths: ReadonlySet<string>;
  currentExpandedPaths: ReadonlySet<string>;
  restoredExpandedPaths: RestoredExpandedPaths;
}

interface SetExpandedDirectoryPathInput {
  currentExpandedPaths: readonly string[];
  directoryPath: string;
  expanded: boolean;
}

export function flattenExplorerTree({
  directories,
  expandedPaths,
  sortOption,
  visibility,
}: FlattenExplorerTreeInput): ExplorerTreeRow[] {
  const root = directories.get(".");
  if (!root) {
    return [];
  }

  const rows: ExplorerTreeRow[] = [];
  const pending = rowsForDirectory(root, 0, sortOption, visibility).toReversed();

  while (pending.length > 0) {
    const row = pending.pop();
    if (!row) {
      break;
    }
    rows.push(row);

    const entry = row.entry;
    if (entry.kind !== "directory" || !expandedPaths.has(entry.path)) {
      continue;
    }
    const childDirectory = directories.get(entry.path);
    if (!childDirectory) {
      continue;
    }
    const childRows = rowsForDirectory(childDirectory, row.depth + 1, sortOption, visibility);
    for (let index = childRows.length - 1; index >= 0; index -= 1) {
      pending.push(childRows[index]);
    }
  }

  return rows;
}

/**
 * Lists the persisted expanded folders the tree shows, breadth first. A persisted folder the
 * current visibility filters out is kept expanded without being listed, along with the persisted
 * folders under it, so showing it again later reopens it as it was.
 */
export async function restoreExpandedDirectories({
  rootDirectory,
  persistedExpandedPaths,
  visibility,
  requestDirectoryListing,
}: RestoreExpandedDirectoriesInput): Promise<RestoredExpandedPaths> {
  const restoredPaths = ["."];
  const restoredPathSet = new Set(restoredPaths);
  let parentDirectories = [rootDirectory];

  for (let depth = 1; depth <= MAX_AUTO_EXPANDED_DIRECTORY_DEPTH; depth += 1) {
    const pathsToRequest: string[] = [];
    for (const directory of parentDirectories) {
      for (const entry of directory.entries) {
        const isPersistedExpandedDirectory =
          entry.kind === "directory" && persistedExpandedPaths.has(entry.path);
        if (!isPersistedExpandedDirectory || restoredPathSet.has(entry.path)) continue;
        if (isExplorerEntryVisible(entry, visibility)) {
          pathsToRequest.push(entry.path);
          restoredPathSet.add(entry.path);
          continue;
        }
        const keptPaths = persistedPathsWithin(persistedExpandedPaths, entry.path).filter(
          (path) => !restoredPathSet.has(path),
        );
        restoredPaths.push(...keptPaths);
        for (const path of keptPaths) restoredPathSet.add(path);
      }
    }
    if (pathsToRequest.length === 0) {
      break;
    }

    const requestedDirectories = await Promise.all(
      pathsToRequest.map((path) => requestDirectoryListing(path)),
    );
    if (requestedDirectories.includes(DIRECTORY_LISTING_INVALIDATED))
      return DIRECTORY_LISTING_INVALIDATED;
    parentDirectories = [];
    for (const directory of requestedDirectories) {
      if (!directory || directory === DIRECTORY_LISTING_INVALIDATED) {
        continue;
      }
      restoredPaths.push(directory.path);
      parentDirectories.push(directory);
    }
  }

  return restoredPaths;
}

function persistedPathsWithin(
  persistedPaths: ReadonlySet<string>,
  directoryPath: string,
): string[] {
  return Array.from(persistedPaths).filter(
    (path) => path === directoryPath || path.startsWith(`${directoryPath}/`),
  );
}

/** Shows more of the tree, then lists the persisted expanded folders that just became visible. */
export function applyVisibilityAndRestoreExpandedDirectories({
  applyVisibility,
  ...input
}: ApplyVisibilityAndRestoreExpandedDirectoriesInput): Promise<RestoredExpandedPaths> {
  applyVisibility();
  return restoreExpandedDirectories(input);
}

export function reconcileRestoredExpandedPaths({
  persistedExpandedPaths,
  currentExpandedPaths,
  restoredExpandedPaths,
}: ReconcileRestoredExpandedPathsInput): string[] {
  if (restoredExpandedPaths === DIRECTORY_LISTING_INVALIDATED)
    return Array.from(currentExpandedPaths);
  const reconciledPaths = new Set(restoredExpandedPaths);

  for (const path of persistedExpandedPaths) {
    if (!currentExpandedPaths.has(path)) {
      reconciledPaths.delete(path);
    }
  }
  for (const path of currentExpandedPaths) {
    if (!persistedExpandedPaths.has(path)) {
      reconciledPaths.add(path);
    }
  }

  return Array.from(reconciledPaths);
}

export function setExpandedDirectoryPath({
  currentExpandedPaths,
  directoryPath,
  expanded,
}: SetExpandedDirectoryPathInput): string[] {
  const nextPaths = new Set(currentExpandedPaths);
  if (expanded) {
    nextPaths.add(directoryPath);
  } else {
    nextPaths.delete(directoryPath);
  }
  return Array.from(nextPaths);
}

function rowsForDirectory(
  directory: ExplorerDirectory,
  depth: number,
  sortOption: SortOption,
  visibility: ExplorerVisibility,
): ExplorerTreeRow[] {
  const visibleEntries = filterVisibleExplorerEntries(directory.entries, visibility);
  const sortedEntries = sortExplorerEntries(visibleEntries, sortOption);
  return sortedEntries.map((entry) => ({ entry, depth }));
}

function sortExplorerEntries(entries: ExplorerEntry[], sortOption: SortOption): ExplorerEntry[] {
  const sorted = [...entries];
  sorted.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "directory" ? -1 : 1;
    }
    switch (sortOption) {
      case "name":
        return a.name.localeCompare(b.name);
      case "modified":
        return new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime();
      case "size":
        return b.size - a.size;
    }
  });
  return sorted;
}

/**
 * Load and expand the path to a directory selected outside the tree, the directory included.
 * Resolves false when one of those listings cannot be loaded.
 */
export async function revealExplorerDirectory(input: {
  directoryPath: string;
  requestDirectoryListing: (path: string) => Promise<DirectoryListingResult>;
  expandPaths: (paths: string[]) => void;
  showHiddenFiles: () => void;
  showGitIgnoredFiles: () => void;
}): Promise<boolean> {
  if (isHiddenExplorerPath(input.directoryPath)) input.showHiddenFiles();
  const paths = ["."];
  if (input.directoryPath !== ".") {
    const segments = input.directoryPath.split("/").filter(Boolean);
    for (let length = 1; length <= segments.length; length += 1) {
      paths.push(segments.slice(0, length).join("/"));
    }
  }
  let crossesIgnoredDirectory = false;
  for (const [index, path] of paths.entries()) {
    const directory = await input.requestDirectoryListing(path);
    if (!directory || directory === DIRECTORY_LISTING_INVALIDATED) return false;
    const childPath = paths[index + 1];
    if (childPath && directory.entries.some((entry) => entry.path === childPath && entry.ignored)) {
      crossesIgnoredDirectory = true;
    }
  }
  if (crossesIgnoredDirectory) input.showGitIgnoredFiles();
  input.expandPaths(paths);
  return true;
}

/**
 * Load and expand the ancestors of an entry selected outside the tree. Resolves false when the
 * entry is not in its parent's listing.
 */
export async function revealExplorerEntry({
  entryPath,
  requestDirectoryListing,
  expandPaths,
  showHiddenFiles,
  showGitIgnoredFiles,
}: {
  entryPath: string;
  requestDirectoryListing: (path: string) => Promise<DirectoryListingResult>;
  expandPaths: (paths: string[]) => void;
  showHiddenFiles: () => void;
  showGitIgnoredFiles: () => void;
}): Promise<boolean> {
  if (isHiddenExplorerPath(entryPath)) showHiddenFiles();
  const parentPath = parentExplorerPath(entryPath);
  let found = false;
  let ignored = false;
  await revealExplorerDirectory({
    directoryPath: parentPath,
    expandPaths,
    showHiddenFiles,
    showGitIgnoredFiles,
    requestDirectoryListing: async (path) => {
      const directory = await requestDirectoryListing(path);
      if (path === parentPath && directory && directory !== DIRECTORY_LISTING_INVALIDATED) {
        const entry = directory.entries.find((candidate) => candidate.path === entryPath);
        found = entry !== undefined;
        ignored = entry?.ignored === true;
      }
      return directory;
    },
  });
  if (ignored) showGitIgnoredFiles();
  return found;
}

/**
 * Whether the listing holds an entry called `name` that Git ignores. A create or rename that lands
 * on an ignored name uses it to turn ignored files on, so the new entry does not vanish.
 */
export function isListedEntryGitIgnored(listing: DirectoryListingResult, name: string): boolean {
  if (!listing || listing === DIRECTORY_LISTING_INVALIDATED) return false;
  return listing.entries.some((entry) => entry.name === name && entry.ignored === true);
}

/**
 * Whether the tree can show `path`: no folder on the way to it is filtered out. A folder whose
 * parent listing is not cached counts as visible, since nothing says otherwise.
 */
function isExplorerPathVisible({
  path,
  directories,
  visibility,
}: {
  path: string;
  directories: ReadonlyMap<string, ExplorerDirectory>;
  visibility: ExplorerVisibility;
}): boolean {
  if (path === ".") return true;
  if (!visibility.showHiddenFiles && isHiddenExplorerPath(path)) return false;
  if (visibility.showGitIgnoredFiles) return true;
  const segments = path.split("/");
  return segments.every((_, index) => {
    const ancestorPath = segments.slice(0, index + 1).join("/");
    const entry = directories
      .get(parentExplorerPath(ancestorPath))
      ?.entries.find((candidate) => candidate.path === ancestorPath);
    return entry?.ignored !== true;
  });
}

/**
 * Files Refresh: re-lists the expanded directories (and the root), and drops the cached
 * listing of every other directory. Expanding a directory only fetches when it has no
 * cached listing, so keeping a collapsed directory's old listing would show it as it was
 * before the refresh.
 */
export async function refreshExplorerDirectories({
  hasWorkspaceScope,
  expandedPaths,
  directories,
  visibility,
  requestDirectoryListing,
  invalidateDirectoryListings,
}: {
  hasWorkspaceScope: boolean;
  expandedPaths: Set<string>;
  /** The cached listings, which say which expanded folders Git ignores. */
  directories: ReadonlyMap<string, ExplorerDirectory>;
  visibility: ExplorerVisibility;
  requestDirectoryListing: (
    path: string,
    opts?: { recordHistory?: boolean; setCurrentPath?: boolean },
  ) => Promise<DirectoryListingResult>;
  invalidateDirectoryListings: (retainedPaths: readonly string[]) => void;
}): Promise<null> {
  if (!hasWorkspaceScope) {
    return null;
  }
  const directoryPaths = Array.from(expandedPaths).filter((path) =>
    isExplorerPathVisible({ path, directories, visibility }),
  );
  if (!directoryPaths.includes(".")) {
    directoryPaths.unshift(".");
  }
  invalidateDirectoryListings(directoryPaths);
  await Promise.all(
    directoryPaths.map((path) =>
      requestDirectoryListing(path, {
        recordHistory: false,
        setCurrentPath: false,
      }),
    ),
  );
  return null;
}
