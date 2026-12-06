import type { ExplorerEntry } from "@/stores/session-store";
import type { PanelState } from "@/stores/panel-store";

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

export function filterVisibleExplorerEntries(
  entries: ExplorerEntry[],
  visibility: ExplorerVisibility,
): ExplorerEntry[] {
  if (visibility.showHiddenFiles && visibility.showGitIgnoredFiles) {
    return entries;
  }
  return entries.filter((entry) => isExplorerEntryVisible(entry, visibility));
}
