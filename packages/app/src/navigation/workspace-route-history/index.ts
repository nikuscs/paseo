export interface WorkspaceHistorySyncInput {
  targetRoute: string;
  willShrinkStack: boolean;
}

export interface WorkspaceHistoryRecorder {
  recordWorkspaceNavigation(input: WorkspaceHistorySyncInput): void;
  suppressNextWorkspaceSync(input: WorkspaceHistorySyncInput): void;
}

export interface WorkspaceHistoryNavigator {
  navigateToWorkspaceWithoutHistory(route: string): void;
  pushRoute(route: string): void;
  goBackInNavigator(): void;
  isFocusedOnWorkspace(): boolean;
  matchesUnderlyingPathname(pathname: string): boolean;
}

/** Native keeps main's POP_TO/dismissTo navigation unchanged; browser history runs on web/Electron. */
export const isWorkspaceRouteHistorySupported = false;

export function installWorkspaceRouteHistory(): void {}

export function attachWorkspaceRouteHistoryNavigator(
  _navigator: WorkspaceHistoryNavigator,
): () => void {
  return () => {};
}

export function recordWorkspaceRouteHistory(_input: WorkspaceHistorySyncInput): void {}

export function suppressNextWorkspaceHistorySync(_input: WorkspaceHistorySyncInput): void {}
