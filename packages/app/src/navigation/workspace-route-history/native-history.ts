import { parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import type {
  WorkspaceHistoryNavigator,
  WorkspaceHistoryRecordInput,
  WorkspaceHistoryStateSnapshot,
  WorkspaceRouteHistoryController,
} from "./types";

const MAX_BACK_STACK_ENTRIES = 50;

interface RestoredRouteAnchor {
  depth: number;
}

export function createNativeWorkspaceHistory(): WorkspaceRouteHistoryController {
  let navigator: WorkspaceHistoryNavigator | null = null;
  let backStack: string[] = [];
  let restored: RestoredRouteAnchor | null = null;
  let isApplyingHistoryStep = false;

  function appendBackEntry(route: string): void {
    const trimmed = route.trim();
    if (!trimmed) {
      return;
    }
    if (backStack[backStack.length - 1] === trimmed) {
      return;
    }
    backStack.push(trimmed);
    if (backStack.length > MAX_BACK_STACK_ENTRIES) {
      backStack = backStack.slice(backStack.length - MAX_BACK_STACK_ENTRIES);
    }
  }

  function applyPoppedTarget(
    activeNavigator: WorkspaceHistoryNavigator,
    targetRoute: string,
    options: { replaceTop: boolean; baseDepth: number },
  ): void {
    isApplyingHistoryStep = true;
    try {
      if (parseHostWorkspaceRouteFromPathname(targetRoute)) {
        restored = null;
        activeNavigator.navigateToWorkspaceWithoutHistory(targetRoute);
        return;
      }

      if (options.replaceTop) {
        restored = { depth: options.baseDepth };
        activeNavigator.replaceRoute(targetRoute);
        return;
      }

      restored = { depth: options.baseDepth + 1 };
      activeNavigator.pushRoute(targetRoute);
    } finally {
      isApplyingHistoryStep = false;
    }
  }

  return {
    install() {},

    attachNavigator(nextNavigator) {
      navigator = nextNavigator;
      return () => {
        if (navigator === nextNavigator) {
          navigator = null;
        }
      };
    },

    recordWorkspaceNavigation(input: WorkspaceHistoryRecordInput) {
      // When leaving a screen that was itself restored from backStack, the dormant workspace
      // underneath belongs to the screen we came back from — keep backStack's existing base
      // instead of duplicating that dormant workspace.
      const routesToRecord =
        restored !== null && input.poppedRoutes.length > 1
          ? input.poppedRoutes.slice(1)
          : input.poppedRoutes;
      restored = null;

      for (const route of routesToRecord) {
        appendBackEntry(route);
      }
    },

    suppressNextWorkspaceSync() {},

    goBack() {
      if (!navigator) {
        return false;
      }

      if (navigator.isFocusedOnWorkspace()) {
        const previousRoute = backStack.pop();
        if (!previousRoute) {
          return false;
        }
        applyPoppedTarget(navigator, previousRoute, {
          replaceTop: false,
          baseDepth: navigator.getCurrentStackDepth(),
        });
        return true;
      }

      const currentDepth = navigator.getCurrentStackDepth();
      if (restored !== null && currentDepth <= restored.depth && backStack.length > 0) {
        const previousRoute = backStack.pop();
        if (!previousRoute) {
          return false;
        }
        applyPoppedTarget(navigator, previousRoute, {
          replaceTop: true,
          baseDepth: currentDepth,
        });
        return true;
      }

      return false;
    },

    handleNavigationStateChange(snapshot: WorkspaceHistoryStateSnapshot) {
      if (isApplyingHistoryStep || !navigator || restored === null) {
        return;
      }

      // iOS swipe-back or a header back button popped the restored non-workspace screen natively,
      // exposing the dormant workspace underneath. Advance to the real previous entry instead.
      if (snapshot.stackDepth >= restored.depth) {
        return;
      }

      restored = null;
      if (!snapshot.isFocusedOnWorkspace || backStack.length === 0) {
        return;
      }

      const previousRoute = backStack.pop();
      if (!previousRoute) {
        return;
      }
      applyPoppedTarget(navigator, previousRoute, {
        replaceTop: false,
        baseDepth: snapshot.stackDepth,
      });
    },

    reset() {
      backStack = [];
      restored = null;
      isApplyingHistoryStep = false;
    },

    dispose() {
      navigator = null;
      backStack = [];
      restored = null;
      isApplyingHistoryStep = false;
    },
  };
}
