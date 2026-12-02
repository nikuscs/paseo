export interface WorkspaceHistoryRecordInput {
  targetRoute: string;
  poppedRoutes: readonly string[];
  willShrinkStack: boolean;
}

export interface WorkspaceHistorySyncInput {
  targetRoute: string;
  willShrinkStack: boolean;
}

export interface WorkspaceHistoryNavigator {
  navigateToWorkspaceWithoutHistory(route: string): void;
  pushRoute(route: string): void;
  replaceRoute(route: string): void;
  goBackInNavigator(): void;
  isFocusedOnWorkspace(): boolean;
  getCurrentStackDepth(): number;
  getUnderlyingRoutePath(): string | null;
}

export interface WorkspaceHistoryStateSnapshot {
  stackDepth: number;
  isFocusedOnWorkspace: boolean;
}

export interface WorkspaceRouteHistoryController {
  install(): void;
  attachNavigator(navigator: WorkspaceHistoryNavigator): () => void;
  recordWorkspaceNavigation(input: WorkspaceHistoryRecordInput): void;
  suppressNextWorkspaceSync(input: WorkspaceHistorySyncInput): void;
  goBack(): boolean;
  handleNavigationStateChange(snapshot: WorkspaceHistoryStateSnapshot): void;
  reset(): void;
  dispose(): void;
}
