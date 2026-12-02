import { describe, expect, it } from "vitest";
import { createNativeWorkspaceHistory } from "./native-history";
import type { WorkspaceHistoryNavigator } from "./types";

function createSimulatedNativeStack(initialRoute: string) {
  let stack = [initialRoute];
  const history = createNativeWorkspaceHistory();

  const navigator: WorkspaceHistoryNavigator = {
    navigateToWorkspaceWithoutHistory(route) {
      stack = [route];
    },
    pushRoute(route) {
      stack = [...stack, route];
    },
    replaceRoute(route) {
      stack = [...stack.slice(0, -1), route];
    },
    goBackInNavigator() {
      if (stack.length > 1) {
        stack = stack.slice(0, -1);
      }
    },
    isFocusedOnWorkspace: () => (stack[stack.length - 1] ?? "").includes("/workspace/"),
    getCurrentStackDepth: () => stack.length,
    getUnderlyingRoutePath: () => stack[stack.length - 2] ?? null,
  };

  history.attachNavigator(navigator);

  function openWorkspace(targetRoute: string) {
    const current = stack[stack.length - 1] ?? "";
    if (current === targetRoute) {
      return;
    }
    const willShrinkStack = stack.length > 1;
    history.recordWorkspaceNavigation({
      targetRoute,
      poppedRoutes: [...stack],
      willShrinkStack,
    });
    stack = [targetRoute];
  }

  function pushNonWorkspace(route: string) {
    stack = [...stack, route];
    history.handleNavigationStateChange({
      stackDepth: stack.length,
      isFocusedOnWorkspace: false,
    });
  }

  function pressBack(): boolean {
    if (history.goBack()) {
      return true;
    }
    if (stack.length > 1) {
      stack = stack.slice(0, -1);
      history.handleNavigationStateChange({
        stackDepth: stack.length,
        isFocusedOnWorkspace: (stack[stack.length - 1] ?? "").includes("/workspace/"),
      });
      return true;
    }
    return false;
  }

  return {
    history,
    openWorkspace,
    pushNonWorkspace,
    pressBack,
    getCurrentRoute: () => stack[stack.length - 1],
    getStack: () => [...stack],
  };
}

describe("createNativeWorkspaceHistory", () => {
  it("returns to workspace A after navigating from workspace A to workspace B", () => {
    const app = createSimulatedNativeStack("/h/server-1/workspace/workspace-a");

    app.openWorkspace("/h/server-1/workspace/workspace-b");
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-b"]);

    expect(app.pressBack()).toBe(true);
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-a"]);
    expect(app.pressBack()).toBe(false);
  });

  it("returns to Settings then back to workspace A after Workspace A -> Settings -> Workspace B", () => {
    const app = createSimulatedNativeStack("/h/server-1/workspace/workspace-a");

    app.pushNonWorkspace("/settings/general");
    expect(app.getCurrentRoute()).toBe("/settings/general");

    app.openWorkspace("/h/server-1/workspace/workspace-b");
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-b"]);

    expect(app.pressBack()).toBe(true);
    expect(app.getCurrentRoute()).toBe("/settings/general");

    expect(app.pressBack()).toBe(true);
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-a"]);
    expect(app.pressBack()).toBe(false);
  });

  it("returns to a plugin screen then back to workspace A", () => {
    const app = createSimulatedNativeStack("/h/server-1/workspace/workspace-a");

    app.pushNonWorkspace("/h/server-1/plugin/bots/screen/bot-2?botId=bot-2");
    app.openWorkspace("/h/server-1/workspace/workspace-b");

    expect(app.pressBack()).toBe(true);
    expect(app.getCurrentRoute()).toBe("/h/server-1/plugin/bots/screen/bot-2?botId=bot-2");

    expect(app.pressBack()).toBe(true);
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-a"]);
  });

  it("unwinds nested non-workspace screens pushed on top of a restored screen before rewinding further", () => {
    const app = createSimulatedNativeStack("/h/server-1/workspace/workspace-a");

    app.pushNonWorkspace("/settings/general");
    app.openWorkspace("/h/server-1/workspace/workspace-b");

    // Back #1 restores Settings.
    expect(app.pressBack()).toBe(true);
    expect(app.getCurrentRoute()).toBe("/settings/general");

    // Navigate deeper inside Settings.
    app.pushNonWorkspace("/settings/hosts/server-1/plugins");
    expect(app.getCurrentRoute()).toBe("/settings/hosts/server-1/plugins");

    // Back #2 pops Host Plugins back to Settings via the native stack.
    expect(app.pressBack()).toBe(true);
    expect(app.getCurrentRoute()).toBe("/settings/general");

    // Back #3 returns to Workspace A, not dormant Workspace B.
    expect(app.pressBack()).toBe(true);
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-a"]);
  });

  it("advances to workspace A when an iOS swipe-back pops a restored Settings screen natively", () => {
    const app = createSimulatedNativeStack("/h/server-1/workspace/workspace-a");

    app.pushNonWorkspace("/settings/general");
    app.openWorkspace("/h/server-1/workspace/workspace-b");

    // Restore Settings.
    expect(app.history.goBack()).toBe(true);
    expect(app.getCurrentRoute()).toBe("/settings/general");

    // Simulate iOS native stack swipe-back popping Settings directly (without calling history.goBack()).
    app.history.handleNavigationStateChange({
      stackDepth: 1,
      isFocusedOnWorkspace: true,
    });
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-a"]);
  });

  it("does not duplicate the dormant workspace when re-branching from a restored screen", () => {
    const app = createSimulatedNativeStack("/h/server-1/workspace/workspace-a");

    app.pushNonWorkspace("/settings/general");
    app.openWorkspace("/h/server-1/workspace/workspace-b");

    // Back to Settings, then open Workspace C instead.
    expect(app.pressBack()).toBe(true);
    expect(app.getCurrentRoute()).toBe("/settings/general");

    app.openWorkspace("/h/server-1/workspace/workspace-c");

    // Back returns to Settings, then Workspace A (never dormant B).
    expect(app.pressBack()).toBe(true);
    expect(app.getCurrentRoute()).toBe("/settings/general");
    expect(app.pressBack()).toBe(true);
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-a"]);
  });

  it("adds no duplicate entry when opening the workspace that is already open", () => {
    const app = createSimulatedNativeStack("/h/server-1/workspace/workspace-a");

    app.openWorkspace("/h/server-1/workspace/workspace-b");
    app.openWorkspace("/h/server-1/workspace/workspace-b");

    expect(app.pressBack()).toBe(true);
    expect(app.getStack()).toEqual(["/h/server-1/workspace/workspace-a"]);
    expect(app.pressBack()).toBe(false);
  });
});
