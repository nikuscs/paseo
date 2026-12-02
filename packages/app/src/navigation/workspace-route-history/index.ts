import { BackHandler, Platform } from "react-native";
import { createNativeWorkspaceHistory } from "./native-history";
import type {
  WorkspaceHistoryNavigator,
  WorkspaceHistoryRecordInput,
  WorkspaceHistoryStateSnapshot,
  WorkspaceHistorySyncInput,
} from "./types";

export type {
  WorkspaceHistoryNavigator,
  WorkspaceHistoryRecordInput,
  WorkspaceHistoryStateSnapshot,
  WorkspaceHistorySyncInput,
  WorkspaceRouteHistoryController,
} from "./types";

const sharedHistory = createNativeWorkspaceHistory();

export function installWorkspaceRouteHistory(): void {
  sharedHistory.install();
}

export function attachWorkspaceRouteHistoryNavigator(
  navigator: WorkspaceHistoryNavigator,
): () => void {
  const detachNavigator = sharedHistory.attachNavigator(navigator);
  if (Platform.OS !== "android") {
    return detachNavigator;
  }

  // Subscribe only on Android; react-native-web logs an error on BackHandler subscriptions.
  const subscription = BackHandler.addEventListener("hardwareBackPress", () =>
    sharedHistory.goBack(),
  );
  return () => {
    subscription.remove();
    detachNavigator();
  };
}

export function recordWorkspaceRouteHistory(input: WorkspaceHistoryRecordInput): void {
  sharedHistory.recordWorkspaceNavigation(input);
}

export function suppressNextWorkspaceHistorySync(input: WorkspaceHistorySyncInput): void {
  sharedHistory.suppressNextWorkspaceSync(input);
}

export function goBackWorkspaceRouteHistory(): boolean {
  return sharedHistory.goBack();
}

export function handleWorkspaceHistoryStateChange(snapshot: WorkspaceHistoryStateSnapshot): void {
  sharedHistory.handleNavigationStateChange(snapshot);
}

export function resetWorkspaceRouteHistory(): void {
  sharedHistory.reset();
}
