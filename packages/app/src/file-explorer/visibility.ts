import type { ExplorerDirectory, ExplorerEntry } from "@/stores/session-store";
import type { PanelState } from "@/stores/panel-store";
import { parentExplorerPath } from "@/utils/explorer-paths";

export interface ExplorerVisibility {
  showHiddenFiles: boolean;
  /** Only hides anything when the daemon marks ignored entries (`fsEntryGitIgnored`). */
  showGitIgnoredFiles: boolean;
}

export function selectExplorerVisibility(
  state: Pick<PanelState, "explorerShowHiddenFiles" | "explorerShowGitIgnoredFiles">,
): ExplorerVisibility {
  return {
    showHiddenFiles: state.explorerShowHiddenFiles,
    showGitIgnoredFiles: state.explorerShowGitIgnoredFiles,
  };
}

export function isHiddenExplorerPath(path: string): boolean {
  return path
    .split("/")
    .some((segment) => segment !== "." && segment !== ".." && segment.startsWith("."));
}

export function isExplorerEntryVisible(
  entry: ExplorerEntry,
  visibility: ExplorerVisibility,
): boolean {
  if (!visibility.showHiddenFiles && entry.name.startsWith(".")) return false;
  if (!visibility.showGitIgnoredFiles && entry.ignored === true) return false;
  return true;
}

/**
 * Whether the tree can show `path`: no folder on the way to it is filtered out. A folder whose
 * parent listing is not cached counts as visible, since nothing says otherwise.
 */
export function isExplorerPathVisible({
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

export function filterVisibleExplorerEntries(
  entries: readonly ExplorerEntry[],
  visibility: ExplorerVisibility,
): readonly ExplorerEntry[] {
  if (visibility.showHiddenFiles && visibility.showGitIgnoredFiles) {
    return entries;
  }
  return entries.filter((entry) => isExplorerEntryVisible(entry, visibility));
}
