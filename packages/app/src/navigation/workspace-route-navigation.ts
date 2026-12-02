import type {
  NavigationAction,
  NavigationContainerRef,
  NavigationContainerRefWithCurrent,
} from "expo-router/react-navigation";
import { router, type Href } from "expo-router";
import {
  decodeWorkspaceIdFromPathSegment,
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
const HOST_AGENT_ROUTE_NAME = "agent/[agentId]";
const INTERNAL_ROOT_ROUTE_NAME = "__root";

export interface NavigateToHostWorkspaceRouteDeps {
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
    if (typeof route.name === "string" && route.name !== INTERNAL_ROOT_ROUTE_NAME) {
      lastName = route.name;
    }
    cursor = route.state;
  }
  return (
    lastName === null ||
    lastName === "index" ||
    lastName === HOST_AGENT_ROUTE_NAME ||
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

function dispatchHostWorkspacePopTo(
  route: string,
  hostStack: MountedRouteStack,
  navigation: NavigationContainerRef<ReactNavigation.RootParamList>,
): boolean {
  const selection = parseHostWorkspaceRouteFromPathname(route);
  if (!selection) return false;
  const open = getHostWorkspaceOpenParamFromPathname(route);

  const action: NavigationAction = {
    type: "POP_TO",
    target: hostStack.key,
    payload: {
      name: ROOT_HOST_ROUTE_NAME,
      params: {
        serverId: selection.serverId,
        screen: HOST_WORKSPACE_ROUTE_NAME,
        params: {
          serverId: selection.serverId,
          workspaceId: encodeWorkspaceIdForPathSegment(selection.workspaceId),
          ...(open ? { open } : {}),
        },
        // React Navigation consumes this nested hint when resolving the host child screen.
        // The browser-route canonicalizer strips the resulting ?pop=true URL artifact.
        // Removing it lets repeated /new -> workspace hops append hidden deck entries.
        pop: true,
      },
    },
  };
  navigation.dispatch(action);
  return true;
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

  const rootState = navigation.getRootState();
  const isTransientCurrent = isTransientFocusedRoute(rootState);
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
  deps.dismissTo(route);
}

function flushPendingIntent(): void {
  const navigation = rootNavigationRef?.current;
  if (!pendingIntent || !navigation?.isReady()) return;

  const intent = pendingIntent;
  pendingIntent = null;

  // On native, keep main's POP_TO / dismissTo behavior unchanged.
  if (!isWorkspaceRouteHistorySupported && !intent.deps.history) {
    const hostStack = findStackWithMountedRouteName(
      navigation.getRootState(),
      ROOT_HOST_ROUTE_NAME,
    );
    if (
      hostStack &&
      hostStack.focusedRouteName !== ROOT_HOST_ROUTE_NAME &&
      dispatchHostWorkspacePopTo(intent.route, hostStack, navigation)
    ) {
      return;
    }
    intent.deps.dismissTo(intent.route);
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
 * The workspace on screen right now, read from the focused route, or null on any other screen
 * (Settings, New workspace, ...). Unlike a component's last render, it stays correct for work that
 * finishes after the screen that started it is gone.
 */
export function getFocusedWorkspaceSelection(): { serverId: string; workspaceId: string } | null {
  // Typed routes narrow the container's route to `never`; this only reads name and params.
  const route = rootNavigationRef?.current?.getCurrentRoute() as
    | { name: string; params?: { serverId?: unknown; workspaceId?: unknown } }
    | undefined;
  if (route?.name !== HOST_WORKSPACE_ROUTE_NAME) return null;
  const params = route.params;
  if (typeof params?.serverId !== "string" || typeof params.workspaceId !== "string") return null;
  const workspaceId = decodeWorkspaceIdFromPathSegment(params.workspaceId);
  return workspaceId ? { serverId: params.serverId, workspaceId } : null;
}

export function navigateToHostWorkspaceRoute(
  route: string,
  deps: NavigateToHostWorkspaceRouteDeps = defaultNavigateToHostWorkspaceRouteDeps,
): void {
  pendingIntent = { route, deps, recordHistory: true };
  flushPendingIntent();
}
