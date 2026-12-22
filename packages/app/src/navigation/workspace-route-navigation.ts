import type {
  NavigationAction,
  NavigationContainerRef,
  NavigationContainerRefWithCurrent,
} from "expo-router/react-navigation";
import { router, type Href } from "expo-router";
import {
  deriveRouteLocationFromRootState,
  getFocusedRouteFromNavigationState,
  isNavigationStateLike,
  type RouteLocation,
} from "@/navigation/route-location";
import {
  decodeHostRouteSegment,
  encodeWorkspaceIdForPathSegment,
  getHostWorkspaceOpenParamFromPathname,
  parseHostWorkspaceRouteFromPathname,
} from "@/utils/host-routes";
import {
  attachWorkspaceRouteHistoryNavigator,
  isWorkspaceRouteHistorySupported,
  recordWorkspaceRouteHistory,
  suppressNextWorkspaceHistorySync,
  type WorkspaceHistoryRecorder,
} from "./workspace-route-history";

const ROOT_HOST_ROUTE_NAME = "h/[serverId]";
const HOST_WORKSPACE_ROUTE_NAME = "workspace/[workspaceId]/index";

interface NavigateToHostWorkspaceRouteDeps {
  dismissTo(route: string): void;
  push?(route: string): void;
  history?: WorkspaceHistoryRecorder;
}

const defaultHistory: WorkspaceHistoryRecorder = {
  recordWorkspaceNavigation: recordWorkspaceRouteHistory,
  suppressNextWorkspaceSync: suppressNextWorkspaceHistorySync,
};

const defaultNavigateToHostWorkspaceRouteDeps: Required<NavigateToHostWorkspaceRouteDeps> = {
  dismissTo: (route) => router.dismissTo(route as Href),
  push: (route) => router.push(route as Href),
  history: defaultHistory,
};

interface PendingIntent {
  route: string;
  deps: NavigateToHostWorkspaceRouteDeps;
  recordHistory: boolean;
}

interface NavStateRoute {
  name?: unknown;
  params?: unknown;
  state?: unknown;
}

interface MountedRouteStack {
  key: string;
  focusedIndex: number;
  focusedRouteName: string | null;
  routes: NavStateRoute[];
}

let rootNavigationRef: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList> | null =
  null;
let pendingIntent: PendingIntent | null = null;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getFocusedIndex(index: unknown, length: number): number {
  return typeof index === "number" && Number.isInteger(index) && index >= 0 && index < length
    ? index
    : length - 1;
}

function isTransientFocusedRoute(state: unknown): boolean {
  let cursor = state;
  let lastName: string | null = null;
  while (cursor && typeof cursor === "object") {
    const candidate = cursor as { index?: unknown; routes?: unknown };
    if (!Array.isArray(candidate.routes) || candidate.routes.length === 0) break;
    const focused = candidate.routes[getFocusedIndex(candidate.index, candidate.routes.length)];
    if (!focused || typeof focused !== "object") break;
    const route = focused as NavStateRoute;
    if (typeof route.name === "string" && route.name !== "__root") {
      lastName = route.name;
    }
    cursor = route.state;
  }
  return (
    lastName === null ||
    lastName === "index" ||
    lastName === "agent/[agentId]" ||
    lastName === ROOT_HOST_ROUTE_NAME
  );
}

function formatRoutePathname(
  route: NavStateRoute,
  parentParams: Record<string, unknown> | null = null,
): string | null {
  if (typeof route.name !== "string") return null;
  const params = { ...parentParams, ...asRecord(route.params) };
  const segments: string[] = [];
  for (const segment of route.name.split("/")) {
    if (!segment || (segment.startsWith("(") && segment.endsWith(")"))) continue;
    const match = /^\[(.+)\]$/.exec(segment);
    if (!match) {
      segments.push(segment);
      continue;
    }
    const rawValue = match[1] ? params[match[1]] : undefined;
    if (typeof rawValue !== "string" || !rawValue.trim()) return null;
    segments.push(encodeURIComponent(rawValue));
  }
  if (segments[segments.length - 1] === "index") segments.pop();
  return `/${segments.join("/")}`;
}

function matchesUnderlyingPathname(rootState: unknown, targetPathname: string): boolean {
  const hostStack = findStackWithMountedRouteName(rootState, ROOT_HOST_ROUTE_NAME);
  if (!hostStack || hostStack.focusedRouteName !== ROOT_HOST_ROUTE_NAME) return false;

  const hostRoute = hostStack.routes[hostStack.focusedIndex];
  const workspaceStack = hostRoute
    ? findStackWithMountedRouteName(hostRoute.state, HOST_WORKSPACE_ROUTE_NAME)
    : null;
  if (
    workspaceStack?.focusedRouteName === HOST_WORKSPACE_ROUTE_NAME &&
    workspaceStack.focusedIndex > 0
  ) {
    const under = workspaceStack.routes[workspaceStack.focusedIndex - 1];
    const hostPrefix = formatRoutePathname(hostRoute);
    const leaf = under ? formatRoutePathname(under, asRecord(hostRoute.params)) : null;
    return hostPrefix !== null && leaf !== null && `${hostPrefix}${leaf}` === targetPathname;
  }
  if (hostStack.focusedIndex > 0) {
    const under = hostStack.routes[hostStack.focusedIndex - 1];
    return under ? formatRoutePathname(under) === targetPathname : false;
  }
  return false;
}

function getStringParam(params: unknown, key: string): string | null {
  if (!params || typeof params !== "object") return null;
  const value = (params as Record<string, unknown>)[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

interface FocusedHostStack {
  serverId: string;
  hostStackKey: string;
  hostState: unknown;
}

function findFocusedHostStack(rootState: unknown): FocusedHostStack | null {
  let current: unknown = rootState;
  while (current) {
    const focusedRoute = getFocusedRouteFromNavigationState(current);
    if (!focusedRoute) return null;
    if (focusedRoute.name === ROOT_HOST_ROUTE_NAME) {
      const rawServerId = getStringParam(focusedRoute.params, "serverId");
      const serverId = rawServerId ? decodeHostRouteSegment(rawServerId).trim() : null;
      const hostState = focusedRoute.state;
      const hostStackKey =
        isNavigationStateLike(hostState) && typeof hostState.key === "string"
          ? hostState.key
          : null;
      if (!serverId || !hostStackKey) {
        return null;
      }
      return { serverId, hostStackKey, hostState };
    }
    current = focusedRoute.state;
  }
  return null;
}

interface FocusedHostWorkspaceRoute {
  hostServerId: string;
  hostStackKey: string;
  routeKey: string;
  encodedWorkspaceId: string | null;
  open: string | undefined;
}

function findFocusedHostWorkspaceRoute(rootState: unknown): FocusedHostWorkspaceRoute | null {
  const focusedHost = findFocusedHostStack(rootState);
  if (!focusedHost) return null;
  const focusedLeaf = getFocusedRouteFromNavigationState(focusedHost.hostState);
  if (!focusedLeaf || focusedLeaf.name !== HOST_WORKSPACE_ROUTE_NAME) {
    return null;
  }
  if (typeof focusedLeaf.key !== "string") {
    return null;
  }
  const rawWorkspaceId = getStringParam(focusedLeaf.params, "workspaceId");
  const open = getStringParam(focusedLeaf.params, "open") ?? undefined;
  return {
    hostServerId: focusedHost.serverId,
    hostStackKey: focusedHost.hostStackKey,
    routeKey: focusedLeaf.key,
    encodedWorkspaceId: rawWorkspaceId,
    open,
  };
}

function findStackWithMountedRouteName(
  state: unknown,
  routeName: string,
): MountedRouteStack | null {
  if (!state || typeof state !== "object") return null;
  const candidate = state as { index?: unknown; key?: unknown; routes?: unknown };
  if (!Array.isArray(candidate.routes)) return null;

  const routes = candidate.routes.filter(
    (entry): entry is NavStateRoute => !!entry && typeof entry === "object",
  );
  if (typeof candidate.key === "string" && routes.some((route) => route.name === routeName)) {
    const focusedIndex = getFocusedIndex(candidate.index, routes.length);
    const focusedName = routes[focusedIndex]?.name;
    return {
      key: candidate.key,
      focusedIndex,
      focusedRouteName: typeof focusedName === "string" ? focusedName : null,
      routes,
    };
  }

  for (const route of routes) {
    const childStack = findStackWithMountedRouteName(route.state, routeName);
    if (childStack) return childStack;
  }
  return null;
}

function buildHostWorkspaceLeafParams(
  selection: { serverId: string; workspaceId: string },
  open: string | null | undefined,
): Record<string, string> {
  return {
    serverId: selection.serverId,
    workspaceId: encodeWorkspaceIdForPathSegment(selection.workspaceId),
    ...(open ? { open } : {}),
  };
}

// Cross-host switch OR returning from an app-wide route (/settings, /new, /schedules).
// POP_TO on rootStack targeting h/[serverId] so HostRouteLayout's unknown-host guard,
// HostRouteProvider, and usePreventRemove on Settings/New all run normally.
function buildHostWorkspacePopToAction(
  route: string,
  hostStack: MountedRouteStack,
): NavigationAction | null {
  const selection = parseHostWorkspaceRouteFromPathname(route);
  if (!selection) return null;
  const open = getHostWorkspaceOpenParamFromPathname(route);
  return {
    type: "POP_TO",
    target: hostStack.key,
    payload: {
      name: ROOT_HOST_ROUTE_NAME,
      params: {
        serverId: selection.serverId,
        screen: HOST_WORKSPACE_ROUTE_NAME,
        params: buildHostWorkspaceLeafParams(selection, open),
        // React Navigation consumes this nested hint when resolving the host child screen.
        // The browser-route canonicalizer strips the resulting ?pop=true URL artifact.
        // Removing it lets repeated /new -> workspace hops append hidden deck entries.
        pop: true,
      },
    },
  };
}

function dispatchHostWorkspacePopTo(
  route: string,
  hostStack: MountedRouteStack,
  navigation: NavigationContainerRef<ReactNavigation.RootParamList>,
): boolean {
  const action = buildHostWorkspacePopToAction(route, hostStack);
  if (!action) return false;
  navigation.dispatch(action);
  return true;
}

interface FocusedHostWorkspaceSwitch {
  action: NavigationAction | null;
  willShrinkStack: boolean;
}

/**
 * Upstream's one-frame workspace switch, for the states where the focused route says exactly what
 * to dispatch. A null action means the target is already on screen.
 * - Same host, workspace focused: REPLACE_PARAMS on the focused workspace route.
 * - Same host, another host leaf focused (a plugin screen): POP_TO inside the host stack.
 * Anything else (another host, an app-wide route) returns null, and the caller picks the route.
 * With requireMountedWorkspace (the web history path), a host leaf with no workspace under it
 * returns null too, so the caller can push a real history entry instead.
 */
function planFocusedHostWorkspaceSwitch(
  route: string,
  rootState: unknown,
  options: { requireMountedWorkspace?: boolean } = {},
): FocusedHostWorkspaceSwitch | null {
  const selection = parseHostWorkspaceRouteFromPathname(route);
  if (!selection) return null;
  const open = getHostWorkspaceOpenParamFromPathname(route);
  const leafParams = buildHostWorkspaceLeafParams(selection, open);

  // Case 1: Same-host and already focused on workspace/[workspaceId]/index -> direct REPLACE_PARAMS.
  // Bypasses Expo Router's routingQueue root render, lets StaticContainer skip RootLayout and
  // HostRouteLayout, and replaces params wholesale so stale query keys cannot linger.
  const focusedWorkspace = findFocusedHostWorkspaceRoute(rootState);
  if (focusedWorkspace && focusedWorkspace.hostServerId === selection.serverId) {
    if (
      focusedWorkspace.encodedWorkspaceId === leafParams.workspaceId &&
      focusedWorkspace.open === (open ?? undefined)
    ) {
      return { action: null, willShrinkStack: false };
    }
    return {
      action: {
        type: "REPLACE_PARAMS",
        target: focusedWorkspace.hostStackKey,
        source: focusedWorkspace.routeKey,
        payload: { params: leafParams },
      } as NavigationAction,
      willShrinkStack: false,
    };
  }

  // Case 2: Same-host focused on another host leaf (e.g. plugin/agent/index) -> POP_TO inside hostStack.
  if (focusedWorkspace === null) {
    const focusedHost = findFocusedHostStack(rootState);
    if (
      focusedHost &&
      focusedHost.serverId === selection.serverId &&
      (!options.requireMountedWorkspace ||
        findStackWithMountedRouteName(focusedHost.hostState, HOST_WORKSPACE_ROUTE_NAME) !== null)
    ) {
      return {
        action: {
          type: "POP_TO",
          target: focusedHost.hostStackKey,
          payload: { name: HOST_WORKSPACE_ROUTE_NAME, params: leafParams },
        } as NavigationAction,
        willShrinkStack: true,
      };
    }
  }

  return null;
}

// Native path (no browser history): upstream's one-frame switch, then the root POP_TO for a
// cross-host switch or a return from an app-wide route.
function dispatchHostWorkspaceNavigation(
  route: string,
  navigation: NavigationContainerRef<ReactNavigation.RootParamList>,
): boolean {
  const rootState = navigation.getRootState() ?? navigation.getState();
  const plan = planFocusedHostWorkspaceSwitch(route, rootState);
  if (plan) {
    if (plan.action) navigation.dispatch(plan.action);
    return true;
  }
  const hostStack = findStackWithMountedRouteName(rootState, ROOT_HOST_ROUTE_NAME);
  if (!hostStack) return false;
  // Case 3 & 4: cross-host switch or returning from an app-wide route (/settings, /new, /schedules).
  return dispatchHostWorkspacePopTo(route, hostStack, navigation);
}

function syncBrowserHistory(input: {
  history: WorkspaceHistoryRecorder;
  recordHistory: boolean;
  isTransientCurrent: boolean;
  targetRoute: string;
  willShrinkStack: boolean;
}): void {
  if (input.recordHistory) {
    if (!input.isTransientCurrent) {
      input.history.recordWorkspaceNavigation({
        targetRoute: input.targetRoute,
        willShrinkStack: input.willShrinkStack,
      });
    }
    return;
  }
  input.history.suppressNextWorkspaceSync({
    targetRoute: input.targetRoute,
    willShrinkStack: input.willShrinkStack,
  });
}

function pushNewWorkspaceOrDismiss(input: {
  route: string;
  deps: NavigateToHostWorkspaceRouteDeps;
  history: WorkspaceHistoryRecorder;
  recordHistory: boolean;
  canPush: boolean;
}): void {
  if (input.recordHistory && input.canPush) {
    const pushRoute = input.deps.push ?? defaultNavigateToHostWorkspaceRouteDeps.push;
    pushRoute(input.route);
    return;
  }
  if (!input.recordHistory) {
    input.history.suppressNextWorkspaceSync({ targetRoute: input.route, willShrinkStack: false });
  }
  input.deps.dismissTo(input.route);
}

function applyWorkspaceRouteWithBrowserHistory(
  intent: PendingIntent,
  navigation: NavigationContainerRef<ReactNavigation.RootParamList>,
): void {
  const { route, deps, recordHistory } = intent;
  const history = deps.history ?? defaultHistory;
  const targetSelection = parseHostWorkspaceRouteFromPathname(route);
  if (!targetSelection) {
    deps.dismissTo(route);
    return;
  }

  const focusedSelection = getFocusedWorkspaceSelection();
  const isAlreadyFocused =
    focusedSelection?.serverId === targetSelection.serverId &&
    focusedSelection.workspaceId === targetSelection.workspaceId;
  if (isAlreadyFocused) {
    if (getHostWorkspaceOpenParamFromPathname(route)) {
      if (!recordHistory) {
        history.suppressNextWorkspaceSync({ targetRoute: route, willShrinkStack: false });
      }
      deps.dismissTo(route);
    }
    return;
  }

  const rootState = navigation.getRootState() ?? navigation.getState();
  const isTransientCurrent = isTransientFocusedRoute(rootState);
  // Same-host switches take upstream's one-frame dispatch; the recorder absorbs the replaceState
  // or history.go(-k) it causes just as it does for dismissTo.
  const plan = planFocusedHostWorkspaceSwitch(route, rootState, { requireMountedWorkspace: true });
  if (plan?.action) {
    syncBrowserHistory({
      history,
      recordHistory,
      isTransientCurrent,
      targetRoute: route,
      willShrinkStack: plan.willShrinkStack,
    });
    navigation.dispatch(plan.action);
    return;
  }
  const hostStack = findStackWithMountedRouteName(rootState, ROOT_HOST_ROUTE_NAME);
  if (!hostStack) {
    pushNewWorkspaceOrDismiss({
      route,
      deps,
      history,
      recordHistory,
      canPush: !isTransientCurrent,
    });
    return;
  }

  if (hostStack.focusedRouteName !== ROOT_HOST_ROUTE_NAME) {
    syncBrowserHistory({
      history,
      recordHistory,
      isTransientCurrent,
      targetRoute: route,
      willShrinkStack: true,
    });
    dispatchHostWorkspacePopTo(route, hostStack, navigation);
    return;
  }

  const hostRoute = hostStack.routes[hostStack.focusedIndex];
  const workspaceStack = hostRoute
    ? findStackWithMountedRouteName(hostRoute.state, HOST_WORKSPACE_ROUTE_NAME)
    : null;
  if (!workspaceStack && !isTransientCurrent) {
    pushNewWorkspaceOrDismiss({ route, deps, history, recordHistory, canPush: true });
    return;
  }

  const isLeavingHostSubscreen =
    workspaceStack !== null && workspaceStack.focusedRouteName !== HOST_WORKSPACE_ROUTE_NAME;
  syncBrowserHistory({
    history,
    recordHistory,
    isTransientCurrent,
    targetRoute: route,
    willShrinkStack: isLeavingHostSubscreen,
  });
  // dismissTo keeps the mounted h/[serverId] route and its params, so on another host the
  // workspace would render under the old host. Pop to the host route with the new serverId.
  if (getStringParam(hostRoute?.params, "serverId") !== targetSelection.serverId) {
    dispatchHostWorkspacePopTo(route, hostStack, navigation);
    return;
  }
  deps.dismissTo(route);
}

function flushPendingIntent(): void {
  const navigation = rootNavigationRef?.current;
  if (!pendingIntent || !navigation?.isReady()) return;

  const intent = pendingIntent;
  pendingIntent = null;

  // On native, use upstream's REPLACE_PARAMS / POP_TO dispatch, then dismissTo as the fallback.
  if (!isWorkspaceRouteHistorySupported && !intent.deps.history) {
    if (!dispatchHostWorkspaceNavigation(intent.route, navigation)) {
      intent.deps.dismissTo(intent.route);
    }
    return;
  }

  applyWorkspaceRouteWithBrowserHistory(intent, navigation);
}

export function registerWorkspaceRouteNavigationRef(
  ref: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>,
): () => void {
  rootNavigationRef = ref;
  const unsubscribe = ref.addListener("ready", flushPendingIntent);
  const detachHistory = attachWorkspaceRouteHistoryNavigator({
    navigateToWorkspaceWithoutHistory: (route) => {
      pendingIntent = {
        route,
        deps: defaultNavigateToHostWorkspaceRouteDeps,
        recordHistory: false,
      };
      flushPendingIntent();
    },
    pushRoute: (route) => defaultNavigateToHostWorkspaceRouteDeps.push(route),
    goBackInNavigator: () => ref.current?.goBack(),
    isFocusedOnWorkspace: () => getFocusedWorkspaceSelection() !== null,
    matchesUnderlyingPathname: (pathname) =>
      matchesUnderlyingPathname(ref.current?.getRootState(), pathname),
  });
  flushPendingIntent();
  return () => {
    unsubscribe();
    detachHistory();
    if (rootNavigationRef === ref) rootNavigationRef = null;
  };
}

/**
 * Synchronous imperative reader for the current route location from the root navigation container.
 * Never subscribes React components.
 */
export function getCurrentRouteLocation(): RouteLocation {
  const nav = rootNavigationRef?.current;
  if (!nav) {
    return deriveRouteLocationFromRootState(undefined);
  }
  const rootState = nav.getRootState?.() ?? nav.getState?.();
  return deriveRouteLocationFromRootState(rootState);
}

/**
 * The workspace on screen right now, read from the focused route, or null on any other screen
 * (Settings, New workspace, ...). Unlike a component's last render, it stays correct for work that
 * finishes after the screen that started it is gone.
 */
export function getFocusedWorkspaceSelection(): { serverId: string; workspaceId: string } | null {
  return getCurrentRouteLocation().activeWorkspace;
}

export function navigateToHostWorkspaceRoute(
  route: string,
  deps: NavigateToHostWorkspaceRouteDeps = defaultNavigateToHostWorkspaceRouteDeps,
): void {
  pendingIntent = { route, deps, recordHistory: true };
  flushPendingIntent();
}
