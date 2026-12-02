import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NavigationContainerRefWithCurrent } from "expo-router/react-navigation";
import {
  getFocusedWorkspaceSelection,
  navigateToHostWorkspaceRoute,
  registerWorkspaceRouteNavigationRef,
} from "./workspace-route-navigation";

function createNavigationRef(
  rootState: unknown,
  options: { ready?: boolean; currentRoute?: { name: string; params?: object } } = {},
) {
  const dispatch = vi.fn();
  let ready = options.ready ?? true;
  const readyListeners = new Set<() => void>();
  const navigation = {
    isReady: () => ready,
    getRootState: () => rootState,
    getCurrentRoute: () => options.currentRoute,
    dispatch,
    goBack: vi.fn(),
    addListener: (event: string, listener: () => void) => {
      if (event === "ready") readyListeners.add(listener);
      return () => readyListeners.delete(listener);
    },
  };
  const navigationRef = {
    ...navigation,
    current: navigation,
  } as unknown as NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>;

  return {
    navigationRef,
    dispatch,
    becomeReady() {
      ready = true;
      for (const listener of readyListeners) listener();
    },
  };
}

function createFakeHistory() {
  return {
    recordWorkspaceNavigation: vi.fn(),
    suppressNextWorkspaceSync: vi.fn(),
  };
}

describe("navigateToHostWorkspaceRoute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerWorkspaceRouteNavigationRef(createNavigationRef({}).navigationRef)();
  });

  it("pushes the workspace route when leaving a non-workspace screen with no host route mounted yet", () => {
    const { navigationRef, dispatch } = createNavigationRef({
      key: "root-stack",
      routeNames: ["index", "settings/[section]", "h/[serverId]"],
      routes: [
        { key: "settings-general", name: "settings/[section]", params: { section: "general" } },
      ],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(dismissTo).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/h/server-1/workspace/workspace-a");
    expect(history.recordWorkspaceNavigation).not.toHaveBeenCalled();
  });

  it("falls back to dismissTo from the transient launcher route when no host route is mounted yet", () => {
    const { navigationRef, dispatch } = createNavigationRef({
      key: "root-stack",
      routeNames: ["index", "h/[serverId]"],
      routes: [{ key: "launcher", name: "index" }],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(dismissTo).toHaveBeenCalledWith("/h/server-1/workspace/workspace-a");
    expect(history.recordWorkspaceNavigation).not.toHaveBeenCalled();
  });

  it("pops to the mounted host route, records back history, and targets the requested workspace", () => {
    const { navigationRef, dispatch } = createNavigationRef({
      key: "root-stack",
      index: 1,
      routeNames: ["index", "settings/[section]", "h/[serverId]"],
      routes: [
        {
          key: "host-server-1",
          name: "h/[serverId]",
          params: { serverId: "server-1" },
        },
        { key: "settings-general", name: "settings/[section]", params: { section: "general" } },
      ],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", { dismissTo, history });

    expect(dismissTo).not.toHaveBeenCalled();
    expect(history.recordWorkspaceNavigation).toHaveBeenCalledWith({
      targetRoute: "/h/server-1/workspace/workspace-a",
      willShrinkStack: true,
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "POP_TO",
      target: "root-stack",
      payload: {
        name: "h/[serverId]",
        params: {
          serverId: "server-1",
          screen: "workspace/[workspaceId]/index",
          params: {
            serverId: "server-1",
            workspaceId: "workspace-a",
          },
          pop: true,
        },
      },
    });
  });

  it("uses route navigation when the mounted host route is already focused", () => {
    const { navigationRef, dispatch } = createNavigationRef({
      key: "root-stack",
      index: 0,
      routes: [
        {
          key: "host-server-1",
          name: "h/[serverId]",
          params: { serverId: "server-1" },
        },
      ],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-b", { dismissTo, history });

    expect(dispatch).not.toHaveBeenCalled();
    expect(dismissTo).toHaveBeenCalledWith("/h/server-1/workspace/workspace-b");
  });

  it("records a history step without stacking another screen when switching from workspace A to workspace B", () => {
    const { navigationRef, dispatch } = createNavigationRef(
      {
        key: "root-stack",
        index: 0,
        routes: [
          {
            key: "host-server-1",
            name: "h/[serverId]",
            params: { serverId: "server-1" },
            state: {
              key: "host-stack-1",
              index: 0,
              routes: [
                {
                  key: "ws-1",
                  name: "workspace/[workspaceId]/index",
                  params: { serverId: "server-1", workspaceId: "workspace-a" },
                },
              ],
            },
          },
        ],
      },
      {
        currentRoute: {
          name: "workspace/[workspaceId]/index",
          params: { serverId: "server-1", workspaceId: "workspace-a" },
        },
      },
    );
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-b", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(history.recordWorkspaceNavigation).toHaveBeenCalledWith({
      targetRoute: "/h/server-1/workspace/workspace-b",
      willShrinkStack: false,
    });
    expect(dismissTo).toHaveBeenCalledWith("/h/server-1/workspace/workspace-b");
  });

  it("records a shrinking host-stack history step when leaving a plugin screen with a mounted workspace underneath", () => {
    const { navigationRef, dispatch } = createNavigationRef(
      {
        key: "root-stack",
        index: 0,
        routes: [
          {
            key: "host-server-1",
            name: "h/[serverId]",
            params: { serverId: "server-1" },
            state: {
              key: "host-stack-1",
              index: 1,
              routes: [
                {
                  key: "ws-1",
                  name: "workspace/[workspaceId]/index",
                  params: { serverId: "server-1", workspaceId: "workspace-a" },
                },
                {
                  key: "plugin-1",
                  name: "plugin/[pluginId]/[contributionKind]/[contributionId]",
                  params: {
                    serverId: "server-1",
                    pluginId: "bots",
                    contributionKind: "screen",
                    contributionId: "bot-2",
                  },
                },
              ],
            },
          },
        ],
      },
      {
        currentRoute: {
          name: "plugin/[pluginId]/[contributionKind]/[contributionId]",
          params: {
            serverId: "server-1",
            pluginId: "bots",
            contributionKind: "screen",
            contributionId: "bot-2",
          },
        },
      },
    );
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-b", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(history.recordWorkspaceNavigation).toHaveBeenCalledWith({
      targetRoute: "/h/server-1/workspace/workspace-b",
      willShrinkStack: true,
    });
    expect(dismissTo).toHaveBeenCalledWith("/h/server-1/workspace/workspace-b");
  });

  it("pushes when leaving a cold host-scoped plugin screen with no workspace mounted yet", () => {
    const { navigationRef, dispatch } = createNavigationRef({
      key: "root-stack",
      index: 0,
      routes: [
        {
          key: "host-server-1",
          name: "h/[serverId]",
          params: { serverId: "server-1" },
          state: {
            key: "host-stack-1",
            index: 0,
            routes: [
              {
                key: "plugin-1",
                name: "plugin/[pluginId]/[contributionKind]/[contributionId]",
                params: {
                  serverId: "server-1",
                  pluginId: "bots",
                  contributionKind: "screen",
                  contributionId: "bot-2",
                },
              },
            ],
          },
        },
      ],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-b", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(dismissTo).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/h/server-1/workspace/workspace-b");
    expect(history.recordWorkspaceNavigation).not.toHaveBeenCalled();
  });

  it("adds no duplicate history entry when opening the workspace that is already open", () => {
    const { navigationRef, dispatch } = createNavigationRef(
      {
        key: "root-stack",
        index: 0,
        routes: [
          {
            key: "host-server-1",
            name: "h/[serverId]",
            params: { serverId: "server-1" },
            state: {
              key: "host-stack-1",
              index: 0,
              routes: [
                {
                  key: "ws-1",
                  name: "workspace/[workspaceId]/index",
                  params: { serverId: "server-1", workspaceId: "workspace-a" },
                },
              ],
            },
          },
        ],
      },
      {
        currentRoute: {
          name: "workspace/[workspaceId]/index",
          params: { serverId: "server-1", workspaceId: "workspace-a" },
        },
      },
    );
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(dismissTo).not.toHaveBeenCalled();
    expect(history.recordWorkspaceNavigation).not.toHaveBeenCalled();
  });

  it("delivers an open intent on the current workspace without adding a duplicate history entry", () => {
    const { navigationRef } = createNavigationRef(
      {
        key: "root-stack",
        index: 0,
        routes: [
          {
            key: "host-server-1",
            name: "h/[serverId]",
            params: { serverId: "server-1" },
            state: {
              key: "host-stack-1",
              index: 0,
              routes: [
                {
                  key: "ws-1",
                  name: "workspace/[workspaceId]/index",
                  params: { serverId: "server-1", workspaceId: "workspace-a" },
                },
              ],
            },
          },
        ],
      },
      {
        currentRoute: {
          name: "workspace/[workspaceId]/index",
          params: { serverId: "server-1", workspaceId: "workspace-a" },
        },
      },
    );
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const history = createFakeHistory();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a?open=agent%3Aagent-1", {
      dismissTo,
      history,
    });

    expect(history.recordWorkspaceNavigation).not.toHaveBeenCalled();
    expect(dismissTo).toHaveBeenCalledWith(
      "/h/server-1/workspace/workspace-a?open=agent%3Aagent-1",
    );
  });

  it("preserves a workspace open intent in the POP_TO target", () => {
    const { navigationRef, dispatch } = createNavigationRef({
      key: "root-stack",
      index: 1,
      routes: [
        { key: "host-server-1", name: "h/[serverId]" },
        { key: "new", name: "new" },
      ],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a?open=agent%3Aagent-1");

    expect(dispatch).toHaveBeenCalledWith({
      type: "POP_TO",
      target: "root-stack",
      payload: {
        name: "h/[serverId]",
        params: {
          serverId: "server-1",
          screen: "workspace/[workspaceId]/index",
          params: {
            serverId: "server-1",
            workspaceId: "workspace-a",
            open: "agent:agent-1",
          },
          pop: true,
        },
      },
    });
  });

  it("waits for the root navigator before applying a route intent", () => {
    const { navigationRef, becomeReady } = createNavigationRef(
      {
        key: "root-stack",
        routes: [{ key: "launcher", name: "index" }],
      },
      { ready: false },
    );
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", { dismissTo });
    expect(dismissTo).not.toHaveBeenCalled();

    becomeReady();
    expect(dismissTo).toHaveBeenCalledWith("/h/server-1/workspace/workspace-a");
    becomeReady();
    expect(dismissTo).toHaveBeenCalledTimes(1);
  });

  it("retains an intent submitted before the root ref registers", () => {
    const dismissTo = vi.fn();
    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", { dismissTo });
    expect(dismissTo).not.toHaveBeenCalled();

    const root = createNavigationRef({}, { ready: false });
    const unregister = registerWorkspaceRouteNavigationRef(root.navigationRef);
    expect(dismissTo).not.toHaveBeenCalled();
    root.becomeReady();
    expect(dismissTo).toHaveBeenCalledExactlyOnceWith("/h/server-1/workspace/workspace-a");
    unregister();
  });

  it("keeps only the latest route intent while the root navigator is unavailable", () => {
    const { navigationRef, becomeReady } = createNavigationRef({}, { ready: false });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const firstDismissTo = vi.fn();
    const latestDismissTo = vi.fn();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", {
      dismissTo: firstDismissTo,
    });
    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-b", {
      dismissTo: latestDismissTo,
    });
    becomeReady();

    expect(firstDismissTo).not.toHaveBeenCalled();
    expect(latestDismissTo).toHaveBeenCalledWith("/h/server-1/workspace/workspace-b");
  });

  it("preserves a pending route intent across root navigator re-registration", () => {
    const first = createNavigationRef({}, { ready: false });
    const unregisterFirst = registerWorkspaceRouteNavigationRef(first.navigationRef);
    const dismissTo = vi.fn();
    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", { dismissTo });

    unregisterFirst();
    first.becomeReady();
    expect(dismissTo).not.toHaveBeenCalled();

    const replacement = createNavigationRef({
      key: "root-stack",
      routes: [{ key: "launcher", name: "index" }],
    });
    registerWorkspaceRouteNavigationRef(replacement.navigationRef);

    expect(dismissTo).toHaveBeenCalledWith("/h/server-1/workspace/workspace-a");
  });
});

describe("getFocusedWorkspaceSelection", () => {
  function focus(currentRoute?: { name: string; params?: object }) {
    registerWorkspaceRouteNavigationRef(createNavigationRef({}, { currentRoute }).navigationRef);
  }

  it("returns the workspace on screen", () => {
    focus({
      name: "workspace/[workspaceId]/index",
      params: { serverId: "server-1", workspaceId: "workspace-a" },
    });

    expect(getFocusedWorkspaceSelection()).toEqual({
      serverId: "server-1",
      workspaceId: "workspace-a",
    });
  });

  it("returns null when a non-workspace screen is focused", () => {
    focus({ name: "settings/[section]", params: { section: "general" } });

    expect(getFocusedWorkspaceSelection()).toBeNull();
  });
});
