import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NavigationContainerRefWithCurrent } from "expo-router/react-navigation";
import { parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import { createNativeWorkspaceHistory } from "./workspace-route-history/native-history";
import {
  getFocusedWorkspaceSelection,
  navigateToHostWorkspaceRoute,
  registerWorkspaceRouteNavigationRef,
  resetWorkspaceRouteNavigationHistory,
} from "./workspace-route-navigation";

function createNavigationRef(
  rootState: unknown,
  options: { ready?: boolean; currentRoute?: { name: string; params?: object } } = {},
) {
  const dispatch = vi.fn();
  const goBack = vi.fn();
  let ready = options.ready ?? true;
  const readyListeners = new Set<() => void>();
  const stateListeners = new Set<() => void>();
  const navigation = {
    isReady: () => ready,
    getRootState: () => rootState,
    getCurrentRoute: () => options.currentRoute,
    dispatch,
    goBack,
    addListener: (event: string, listener: () => void) => {
      if (event === "ready") readyListeners.add(listener);
      if (event === "state") stateListeners.add(listener);
      return () => {
        readyListeners.delete(listener);
        stateListeners.delete(listener);
      };
    },
  };
  const navigationRef = {
    ...navigation,
    current: navigation,
  } as unknown as NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>;

  return {
    navigationRef,
    dispatch,
    goBack,
    becomeReady() {
      ready = true;
      for (const listener of readyListeners) listener();
    },
    emitState() {
      for (const listener of stateListeners) listener();
    },
  };
}

function createFakeHistoryDeps() {
  return {
    recordWorkspaceNavigation: vi.fn(),
    suppressNextWorkspaceSync: vi.fn(),
  };
}

describe("navigateToHostWorkspaceRoute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetWorkspaceRouteNavigationHistory();
    registerWorkspaceRouteNavigationRef(createNavigationRef({}).navigationRef)();
  });

  it("pushes the workspace route when leaving a non-workspace screen with no host route mounted yet", () => {
    const { navigationRef, dispatch } = createNavigationRef({
      key: "root-stack",
      routeNames: ["index", "settings/[section]", "h/[serverId]"],
      routes: [
        {
          key: "settings-general",
          name: "settings/[section]",
          params: { section: "general" },
        },
      ],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistoryDeps();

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
    const history = createFakeHistoryDeps();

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
          state: {
            key: "host-stack-1",
            index: 0,
            routes: [
              {
                key: "ws-1",
                name: "workspace/[workspaceId]/index",
                params: { serverId: "server-1", workspaceId: "workspace-prev" },
              },
            ],
          },
        },
        {
          key: "settings-general",
          name: "settings/[section]",
          params: { section: "general" },
        },
      ],
    });
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const history = createFakeHistoryDeps();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-a", { dismissTo, history });

    expect(dismissTo).not.toHaveBeenCalled();
    expect(history.recordWorkspaceNavigation).toHaveBeenCalledWith({
      targetRoute: "/h/server-1/workspace/workspace-a",
      poppedRoutes: ["/h/server-1/workspace/workspace-prev", "/settings/general"],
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
    const history = createFakeHistoryDeps();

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
    const history = createFakeHistoryDeps();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-b", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(history.recordWorkspaceNavigation).toHaveBeenCalledWith({
      targetRoute: "/h/server-1/workspace/workspace-b",
      poppedRoutes: ["/h/server-1/workspace/workspace-a"],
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
                    botId: "bot-2",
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
            botId: "bot-2",
          },
        },
      },
    );
    registerWorkspaceRouteNavigationRef(navigationRef);
    const dismissTo = vi.fn();
    const push = vi.fn();
    const history = createFakeHistoryDeps();

    navigateToHostWorkspaceRoute("/h/server-1/workspace/workspace-b", {
      dismissTo,
      push,
      history,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(history.recordWorkspaceNavigation).toHaveBeenCalledWith({
      targetRoute: "/h/server-1/workspace/workspace-b",
      poppedRoutes: [
        "/h/server-1/workspace/workspace-a",
        "/h/server-1/plugin/bots/screen/bot-2?botId=bot-2",
      ],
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
    const history = createFakeHistoryDeps();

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
    const history = createFakeHistoryDeps();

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
    const history = createFakeHistoryDeps();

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

describe("navigateToHostWorkspaceRoute end-to-end back history", () => {
  interface SimRoute {
    key: string;
    name: string;
    params?: Record<string, unknown>;
    state?: { key: string; index: number; routes: SimRoute[] };
  }

  function createStatefulApp(initialWorkspace: { serverId: string; workspaceId: string }) {
    let rootRoutes: SimRoute[] = [
      {
        key: "host-1",
        name: "h/[serverId]",
        params: { serverId: initialWorkspace.serverId },
        state: {
          key: "host-stack-1",
          index: 0,
          routes: [
            {
              key: "workspace-1",
              name: "workspace/[workspaceId]/index",
              params: {
                serverId: initialWorkspace.serverId,
                workspaceId: initialWorkspace.workspaceId,
              },
            },
          ],
        },
      },
    ];

    const history = createNativeWorkspaceHistory();

    function getCurrentRoute(): SimRoute {
      const topRoot = rootRoutes[rootRoutes.length - 1]!;
      if (topRoot.state) {
        return topRoot.state.routes[topRoot.state.index]!;
      }
      return topRoot;
    }

    function applyWorkspaceTarget(route: string) {
      const parsed = parseHostWorkspaceRouteFromPathname(route);
      if (!parsed) throw new Error(`Expected workspace route: ${route}`);
      const hostIndex = rootRoutes.findIndex((entry) => entry.name === "h/[serverId]");
      if (hostIndex >= 0) {
        const existingHost = rootRoutes[hostIndex]!;
        const existingWorkspace = existingHost.state?.routes[0];
        rootRoutes = [
          ...rootRoutes.slice(0, hostIndex),
          {
            ...existingHost,
            params: { serverId: parsed.serverId },
            state: {
              key: existingHost.state?.key ?? "host-stack-1",
              index: 0,
              routes: [
                {
                  key: existingWorkspace?.key ?? "workspace-1",
                  name: "workspace/[workspaceId]/index",
                  params: { serverId: parsed.serverId, workspaceId: parsed.workspaceId },
                },
              ],
            },
          },
        ];
      }
    }

    function pushNonWorkspaceRoute(route: string) {
      if (route.startsWith("/settings/")) {
        const section = route.slice("/settings/".length);
        rootRoutes = [
          ...rootRoutes,
          { key: `settings-${rootRoutes.length}`, name: "settings/[section]", params: { section } },
        ];
        return;
      }
      throw new Error(`Unsupported test route: ${route}`);
    }

    const navigation = {
      isReady: () => true,
      getRootState: () => ({
        key: "root-stack",
        index: rootRoutes.length - 1,
        routes: rootRoutes,
      }),
      getCurrentRoute: () => getCurrentRoute(),
      dispatch: (action: {
        type: string;
        payload?: { params?: { serverId?: string; params?: { workspaceId?: string } } };
      }) => {
        if (action.type === "POP_TO" && action.payload?.params) {
          const serverId = action.payload.params.serverId ?? "";
          const workspaceId = action.payload.params.params?.workspaceId ?? "";
          applyWorkspaceTarget(`/h/${serverId}/workspace/${workspaceId}`);
        }
      },
      goBack: () => {
        if (rootRoutes.length > 1) {
          rootRoutes = rootRoutes.slice(0, -1);
        }
      },
      addListener: () => () => {},
    };
    const navigationRef = {
      ...navigation,
      current: navigation,
    } as unknown as NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>;

    registerWorkspaceRouteNavigationRef(navigationRef);

    history.attachNavigator({
      navigateToWorkspaceWithoutHistory: (route) => {
        applyWorkspaceTarget(route);
      },
      pushRoute: (route) => {
        pushNonWorkspaceRoute(route);
      },
      replaceRoute: (route) => {
        rootRoutes = rootRoutes.slice(0, -1);
        pushNonWorkspaceRoute(route);
      },
      goBackInNavigator: () => navigation.goBack(),
      isFocusedOnWorkspace: () => getCurrentRoute().name === "workspace/[workspaceId]/index",
      getCurrentStackDepth: () => {
        const top = rootRoutes[rootRoutes.length - 1]!;
        return rootRoutes.length + (top.state ? top.state.routes.length : 0);
      },
      getUnderlyingRoutePath: () => null,
    });

    const deps = {
      dismissTo: (route: string) => applyWorkspaceTarget(route),
      push: (route: string) => {
        if (parseHostWorkspaceRouteFromPathname(route)) {
          applyWorkspaceTarget(route);
        } else {
          pushNonWorkspaceRoute(route);
        }
      },
      history,
    };

    return {
      openWorkspace: (route: string) => navigateToHostWorkspaceRoute(route, deps),
      openSettings: (section = "general") => pushNonWorkspaceRoute(`/settings/${section}`),
      goBack: () => history.goBack(),
      getCurrentRoute,
      getMountedHostCount: () => rootRoutes.filter((r) => r.name === "h/[serverId]").length,
      getMountedWorkspaceScreenCount: () =>
        rootRoutes
          .filter((r) => r.name === "h/[serverId]")
          .reduce(
            (sum, host) =>
              sum +
              (host.state?.routes.filter((r) => r.name === "workspace/[workspaceId]/index")
                .length ?? 0),
            0,
          ),
    };
  }

  it("returns from workspace B to workspace A while keeping a single workspace screen mounted", () => {
    const app = createStatefulApp({ serverId: "server-1", workspaceId: "workspace-a" });

    app.openWorkspace("/h/server-1/workspace/workspace-b");
    expect(app.getCurrentRoute().params).toEqual({
      serverId: "server-1",
      workspaceId: "workspace-b",
    });
    expect(app.getMountedHostCount()).toBe(1);
    expect(app.getMountedWorkspaceScreenCount()).toBe(1);

    expect(app.goBack()).toBe(true);
    expect(app.getCurrentRoute().params).toEqual({
      serverId: "server-1",
      workspaceId: "workspace-a",
    });
    expect(app.getMountedHostCount()).toBe(1);
    expect(app.getMountedWorkspaceScreenCount()).toBe(1);
  });

  it("returns from a workspace opened while on Settings back to Settings, then back to the prior workspace", () => {
    const app = createStatefulApp({ serverId: "server-1", workspaceId: "workspace-a" });

    app.openSettings("general");
    expect(app.getCurrentRoute().name).toBe("settings/[section]");

    app.openWorkspace("/h/server-1/workspace/workspace-b");
    expect(app.getCurrentRoute().params).toEqual({
      serverId: "server-1",
      workspaceId: "workspace-b",
    });
    expect(app.getMountedHostCount()).toBe(1);
    expect(app.getMountedWorkspaceScreenCount()).toBe(1);

    expect(app.goBack()).toBe(true);
    expect(app.getCurrentRoute()).toMatchObject({
      name: "settings/[section]",
      params: { section: "general" },
    });

    expect(app.goBack()).toBe(true);
    expect(app.getCurrentRoute().params).toEqual({
      serverId: "server-1",
      workspaceId: "workspace-a",
    });
  });

  it("adds no duplicate entry when reopening the already-open workspace", () => {
    const app = createStatefulApp({ serverId: "server-1", workspaceId: "workspace-a" });

    app.openWorkspace("/h/server-1/workspace/workspace-b");
    app.openWorkspace("/h/server-1/workspace/workspace-b");

    expect(app.goBack()).toBe(true);
    expect(app.getCurrentRoute().params).toEqual({
      serverId: "server-1",
      workspaceId: "workspace-a",
    });
    expect(app.goBack()).toBe(false);
  });
});
