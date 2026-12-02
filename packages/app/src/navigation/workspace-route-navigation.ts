import type {
  NavigationAction,
  NavigationContainerRef,
  NavigationContainerRefWithCurrent,
} from "expo-router/react-navigation";
import { router, type Href } from "expo-router";
import {
  buildHostWorkspaceRoute,
  decodeWorkspaceIdFromPathSegment,
  encodeWorkspaceIdForPathSegment,
  getHostWorkspaceOpenParamFromPathname,
  parseHostWorkspaceRouteFromPathname,
} from "@/utils/host-routes";
import {
  attachWorkspaceRouteHistoryNavigator,
  goBackWorkspaceRouteHistory,
  handleWorkspaceHistoryStateChange,
  recordWorkspaceRouteHistory,
  resetWorkspaceRouteHistory,
  suppressNextWorkspaceHistorySync,
  type WorkspaceRouteHistoryController,
} from "./workspace-route-history";

const ROOT_HOST_ROUTE_NAME = "h/[serverId]";
const HOST_WORKSPACE_ROUTE_NAME = "workspace/[workspaceId]/index";
const HOST_AGENT_ROUTE_NAME = "agent/[agentId]";
const INTERNAL_ROOT_ROUTE_NAME = "__root";

const INTERNAL_ROUTE_PARAMS = new Set([
  "screen",
  "params",
  "initial",
  "pop",
  "merge",
  "path",
  "open",
]);

export interface NavigateToHostWorkspaceRouteDeps {
  dismissTo(route: string): void;
  push?(route: string): void;
  replace?(route: string): void;
  history?: Pick<
    WorkspaceRouteHistoryController,
    "recordWorkspaceNavigation" | "suppressNextWorkspaceSync"
  >;
}

const defaultHistoryDeps: NonNullable<NavigateToHostWorkspaceRouteDeps["history"]> = {
  recordWorkspaceNavigation: recordWorkspaceRouteHistory,
  suppressNextWorkspaceSync: suppressNextWorkspaceHistorySync,
};

const defaultNavigateToHostWorkspaceRouteDeps: Required<NavigateToHostWorkspaceRouteDeps> = {
  dismissTo: (route) => router.dismissTo(route as Href),
  push: (route) => router.push(route as Href),
  replace: (route) => router.replace(route as Href),
  history: defaultHistoryDeps,
};

interface PendingIntent {
  route: string;
  deps: NavigateToHostWorkspaceRouteDeps;
  recordHistory: boolean;
}

let rootNavigationRef: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList> | null =
  null;
let pendingIntent: PendingIntent | null = null;

interface NavStateRoute {
  key?: unknown;
  name?: unknown;
  params?: unknown;
  state?: unknown;
}

interface NavStateNode {
  key?: unknown;
  index?: unknown;
  routes?: unknown;
}

interface MountedRouteStack {
  key: string;
  focusedIndex: number;
  focusedRouteName: string | null;
  mountedIndex: number;
  routes: NavStateRoute[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function getFocusedIndex(state: NavStateNode, routeCount: number): number {
  if (
    typeof state.index === "number" &&
    Number.isInteger(state.index) &&
    state.index >= 0 &&
    state.index < routeCount
  ) {
    return state.index;
  }
  return routeCount - 1;
}

function getRoutesArray(state: unknown): { node: NavStateNode; routes: NavStateRoute[] } | null {
  const candidate = asRecord(state) as NavStateNode | null;
  if (!candidate || !Array.isArray(candidate.routes) || candidate.routes.length === 0) {
    return null;
  }
  const routes = candidate.routes.filter(
    (entry): entry is NavStateRoute => !!entry && typeof entry === "object",
  );
  if (routes.length === 0) {
    return null;
  }
  return { node: candidate, routes };
}

function readFocusedRouteChain(state: unknown): Array<{
  name: string;
  params: Record<string, unknown> | null;
}> {
  const chain: Array<{ name: string; params: Record<string, unknown> | null }> = [];
  let cursor = state;

  while (cursor) {
    const parsed = getRoutesArray(cursor);
    if (!parsed) {
      break;
    }
    const focused = parsed.routes[getFocusedIndex(parsed.node, parsed.routes.length)];
    if (!focused || typeof focused.name !== "string") {
      break;
    }
    if (focused.name !== INTERNAL_ROOT_ROUTE_NAME) {
      chain.push({ name: focused.name, params: asRecord(focused.params) });
    }
    cursor = focused.state;
  }

  return chain;
}

function mergeChainParams(
  chain: ReadonlyArray<{ name: string; params: Record<string, unknown> | null }>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const entry of chain) {
    if (entry.params) {
      Object.assign(merged, entry.params);
    }
  }
  return merged;
}

function formatWorkspaceChainPath(
  chain: ReadonlyArray<{ name: string; params: Record<string, unknown> | null }>,
): string | null {
  const mergedParams = mergeChainParams(chain);
  const serverId = typeof mergedParams.serverId === "string" ? mergedParams.serverId : "";
  const rawWorkspaceId =
    typeof mergedParams.workspaceId === "string" ? mergedParams.workspaceId : "";
  const workspaceId = rawWorkspaceId ? decodeWorkspaceIdFromPathSegment(rawWorkspaceId) : null;
  if (!serverId || !workspaceId) {
    return null;
  }
  return buildHostWorkspaceRoute(serverId, workspaceId);
}

function formatExtraQueryString(
  mergedParams: Record<string, unknown>,
  consumedParams: ReadonlySet<string>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(mergedParams)) {
    const isInternal =
      consumedParams.has(key) || INTERNAL_ROUTE_PARAMS.has(key) || key.startsWith("__EXPO_ROUTER");
    if (!isInternal && typeof value === "string" && value.length > 0) {
      query.set(key, value);
    }
  }
  return query.toString();
}

function formatRouteChainPath(
  chain: ReadonlyArray<{ name: string; params: Record<string, unknown> | null }>,
): string | null {
  if (chain.length === 0) {
    return null;
  }

  const last = chain[chain.length - 1];
  if (last?.name === HOST_WORKSPACE_ROUTE_NAME) {
    return formatWorkspaceChainPath(chain);
  }

  const mergedParams = mergeChainParams(chain);
  const consumedParams = new Set<string>();
  const pathSegments: string[] = [];

  for (const entry of chain) {
    for (const segment of entry.name.split("/")) {
      if (!segment || (segment.startsWith("(") && segment.endsWith(")"))) {
        continue;
      }
      const dynamicMatch = /^\[(.+)\]$/.exec(segment);
      if (!dynamicMatch) {
        pathSegments.push(segment);
        continue;
      }
      const paramName = dynamicMatch[1];
      const rawValue = paramName ? mergedParams[paramName] : undefined;
      if (!paramName || typeof rawValue !== "string" || rawValue.trim().length === 0) {
        return null;
      }
      consumedParams.add(paramName);
      pathSegments.push(encodeURIComponent(rawValue));
    }
  }

  if (pathSegments[pathSegments.length - 1] === "index") {
    pathSegments.pop();
  }

  const pathname = `/${pathSegments.join("/")}`;
  const search = formatExtraQueryString(mergedParams, consumedParams);
  return search ? `${pathname}?${search}` : pathname;
}

function formatSingleRoutePath(
  route: NavStateRoute,
  prefixChain: ReadonlyArray<{ name: string; params: Record<string, unknown> | null }> = [],
): string | null {
  if (typeof route.name !== "string") {
    return null;
  }
  const entry = { name: route.name, params: asRecord(route.params) };
  const nestedChain = route.state ? readFocusedRouteChain(route.state) : [];
  return formatRouteChainPath([...prefixChain, entry, ...nestedChain]);
}

function isTransientChain(
  chain: ReadonlyArray<{ name: string; params: Record<string, unknown> | null }>,
): boolean {
  if (chain.length === 0) {
    return true;
  }
  const last = chain[chain.length - 1];
  if (!last) {
    return true;
  }
  if (last.name === "index" || last.name === HOST_AGENT_ROUTE_NAME) {
    return true;
  }
  if (last.name === ROOT_HOST_ROUTE_NAME) {
    return true;
  }
  return false;
}

function isTransientRouteEntry(route: NavStateRoute): boolean {
  if (typeof route.name !== "string") {
    return true;
  }
  const nestedChain = route.state ? readFocusedRouteChain(route.state) : [];
  return isTransientChain([{ name: route.name, params: asRecord(route.params) }, ...nestedChain]);
}

function getCurrentStackDepth(state: unknown): number {
  let depth = 0;
  let cursor = state;
  while (cursor) {
    const parsed = getRoutesArray(cursor);
    if (!parsed) {
      break;
    }
    const focusedIndex = getFocusedIndex(parsed.node, parsed.routes.length);
    const focused = parsed.routes[focusedIndex];
    if (!focused || typeof focused.name !== "string") {
      break;
    }
    if (focused.name !== INTERNAL_ROOT_ROUTE_NAME) {
      depth += focusedIndex + 1;
    }
    cursor = focused.state;
  }
  return depth;
}

function getUnderlyingRoutePathFromState(state: unknown): string | null {
  const hostStack = findStackWithMountedRouteName(state, ROOT_HOST_ROUTE_NAME);
  if (!hostStack || hostStack.focusedRouteName !== ROOT_HOST_ROUTE_NAME) {
    return null;
  }
  const hostRoute = hostStack.routes[hostStack.focusedIndex];
  if (!hostRoute || typeof hostRoute.name !== "string") {
    return null;
  }
  const hostEntry = { name: hostRoute.name, params: asRecord(hostRoute.params) };
  const workspaceStack = findStackWithMountedRouteName(hostRoute.state, HOST_WORKSPACE_ROUTE_NAME);
  if (
    workspaceStack &&
    workspaceStack.focusedRouteName === HOST_WORKSPACE_ROUTE_NAME &&
    workspaceStack.focusedIndex > 0
  ) {
    const underHostRoute = workspaceStack.routes[workspaceStack.focusedIndex - 1];
    return underHostRoute && !isTransientRouteEntry(underHostRoute)
      ? formatSingleRoutePath(underHostRoute, [hostEntry])
      : null;
  }
  if (hostStack.focusedIndex > 0) {
    const underRootRoute = hostStack.routes[hostStack.focusedIndex - 1];
    return underRootRoute && !isTransientRouteEntry(underRootRoute)
      ? formatSingleRoutePath(underRootRoute)
      : null;
  }
  return null;
}

function readFocusedWorkspaceSelectionFromNavigation(
  navigation: NavigationContainerRef<ReactNavigation.RootParamList> | null | undefined,
): { serverId: string; workspaceId: string } | null {
  if (!navigation) {
    return null;
  }
  const route = navigation.getCurrentRoute() as
    | { name: string; params?: { serverId?: unknown; workspaceId?: unknown } }
    | undefined;
  if (route) {
    if (route.name !== HOST_WORKSPACE_ROUTE_NAME) {
      return null;
    }
    const params = route.params;
    if (typeof params?.serverId !== "string" || typeof params.workspaceId !== "string") {
      return null;
    }
    const workspaceId = decodeWorkspaceIdFromPathSegment(params.workspaceId);
    return workspaceId ? { serverId: params.serverId, workspaceId } : null;
  }

  const rootState = navigation.getRootState();
  const chain = readFocusedRouteChain(rootState);
  const last = chain[chain.length - 1];
  if (last?.name !== HOST_WORKSPACE_ROUTE_NAME) {
    return null;
  }
  const mergedParams: Record<string, unknown> = {};
  for (const entry of chain) {
    if (entry.params) {
      Object.assign(mergedParams, entry.params);
    }
  }
  if (typeof mergedParams.serverId !== "string" || typeof mergedParams.workspaceId !== "string") {
    return null;
  }
  const workspaceId = decodeWorkspaceIdFromPathSegment(mergedParams.workspaceId);
  return workspaceId ? { serverId: mergedParams.serverId, workspaceId } : null;
}

function findStackWithMountedRouteName(
  state: unknown,
  routeName: string,
): MountedRouteStack | null {
  const parsed = getRoutesArray(state);
  if (!parsed) {
    return null;
  }

  if (typeof parsed.node.key === "string") {
    let mountedIndex = -1;
    for (let index = parsed.routes.length - 1; index >= 0; index -= 1) {
      if (parsed.routes[index]?.name === routeName) {
        mountedIndex = index;
        break;
      }
    }
    if (mountedIndex >= 0) {
      const focusedIndex = getFocusedIndex(parsed.node, parsed.routes.length);
      const focusedRoute = parsed.routes[focusedIndex];
      const focusedRouteName = typeof focusedRoute?.name === "string" ? focusedRoute.name : null;
      return {
        key: parsed.node.key,
        focusedIndex,
        focusedRouteName,
        mountedIndex,
        routes: parsed.routes,
      };
    }
  }

  for (const route of parsed.routes) {
    const childStack = findStackWithMountedRouteName(route.state, routeName);
    if (childStack) {
      return childStack;
    }
  }

  return null;
}

function collectPoppedRoutes(
  stack: MountedRouteStack,
  prefixChain: ReadonlyArray<{ name: string; params: Record<string, unknown> | null }> = [],
): string[] {
  const routes: string[] = [];
  for (let index = stack.mountedIndex; index <= stack.focusedIndex; index += 1) {
    const entry = stack.routes[index];
    if (!entry || isTransientRouteEntry(entry)) {
      continue;
    }
    const formatted = formatSingleRoutePath(entry, prefixChain);
    if (formatted) {
      routes.push(formatted);
    }
  }
  return routes;
}

function dispatchHostWorkspacePopTo(
  route: string,
  hostStack: MountedRouteStack,
  navigation: NavigationContainerRef<ReactNavigation.RootParamList>,
): boolean {
  const selection = parseHostWorkspaceRouteFromPathname(route);
  if (!selection) {
    return false;
  }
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

function recordOrSuppressWorkspaceHistory(input: {
  history: NonNullable<NavigateToHostWorkspaceRouteDeps["history"]>;
  recordHistory: boolean;
  isTransientCurrent: boolean;
  targetRoute: string;
  poppedRoutes: readonly string[];
  willShrinkStack: boolean;
}): void {
  if (input.recordHistory) {
    if (!input.isTransientCurrent) {
      input.history.recordWorkspaceNavigation({
        targetRoute: input.targetRoute,
        poppedRoutes: input.poppedRoutes,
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

function applyFocusedHostWorkspaceRoute(input: {
  route: string;
  deps: NavigateToHostWorkspaceRouteDeps;
  history: NonNullable<NavigateToHostWorkspaceRouteDeps["history"]>;
  pushRoute: (route: string) => void;
  recordHistory: boolean;
  isTransientCurrent: boolean;
  focusedChain: ReadonlyArray<{ name: string; params: Record<string, unknown> | null }>;
  hostStack: MountedRouteStack;
}): void {
  const hostRoute = input.hostStack.routes[input.hostStack.focusedIndex];
  const hostEntry =
    hostRoute && typeof hostRoute.name === "string"
      ? { name: hostRoute.name, params: asRecord(hostRoute.params) }
      : null;
  const workspaceStack = hostRoute
    ? findStackWithMountedRouteName(hostRoute.state, HOST_WORKSPACE_ROUTE_NAME)
    : null;

  if (!workspaceStack && !input.isTransientCurrent) {
    if (input.recordHistory) {
      input.pushRoute(input.route);
      return;
    }
    input.history.suppressNextWorkspaceSync({
      targetRoute: input.route,
      willShrinkStack: false,
    });
    input.deps.dismissTo(input.route);
    return;
  }

  const isLeavingHostSubscreen =
    workspaceStack !== null && workspaceStack.focusedRouteName !== HOST_WORKSPACE_ROUTE_NAME;
  const currentPath = formatRouteChainPath(input.focusedChain);
  let poppedRoutes: string[];
  if (isLeavingHostSubscreen) {
    poppedRoutes = collectPoppedRoutes(workspaceStack, hostEntry ? [hostEntry] : []);
  } else if (currentPath) {
    poppedRoutes = [currentPath];
  } else {
    poppedRoutes = [];
  }

  recordOrSuppressWorkspaceHistory({
    history: input.history,
    recordHistory: input.recordHistory,
    isTransientCurrent: input.isTransientCurrent,
    targetRoute: input.route,
    poppedRoutes,
    willShrinkStack: isLeavingHostSubscreen,
  });
  input.deps.dismissTo(input.route);
}

function applyWorkspaceRoute(
  intent: PendingIntent,
  navigation: NavigationContainerRef<ReactNavigation.RootParamList>,
): void {
  const { route, deps, recordHistory } = intent;
  const history = deps.history ?? defaultHistoryDeps;
  const pushRoute = deps.push ?? defaultNavigateToHostWorkspaceRouteDeps.push;

  const targetSelection = parseHostWorkspaceRouteFromPathname(route);
  if (!targetSelection) {
    deps.dismissTo(route);
    return;
  }

  const targetOpen = getHostWorkspaceOpenParamFromPathname(route);
  const focusedSelection = readFocusedWorkspaceSelectionFromNavigation(navigation);
  const isAlreadyFocused =
    focusedSelection?.serverId === targetSelection.serverId &&
    focusedSelection.workspaceId === targetSelection.workspaceId;
  if (isAlreadyFocused) {
    if (targetOpen) {
      if (!recordHistory) {
        history.suppressNextWorkspaceSync({ targetRoute: route, willShrinkStack: false });
      }
      deps.dismissTo(route);
    }
    return;
  }

  const rootState = navigation.getRootState();
  const focusedChain = readFocusedRouteChain(rootState);
  const isTransientCurrent = isTransientChain(focusedChain);
  const hostStack = findStackWithMountedRouteName(rootState, ROOT_HOST_ROUTE_NAME);

  if (!hostStack) {
    if (recordHistory && !isTransientCurrent) {
      pushRoute(route);
      return;
    }
    if (!recordHistory) {
      history.suppressNextWorkspaceSync({ targetRoute: route, willShrinkStack: false });
    }
    deps.dismissTo(route);
    return;
  }

  if (hostStack.focusedRouteName !== ROOT_HOST_ROUTE_NAME) {
    recordOrSuppressWorkspaceHistory({
      history,
      recordHistory,
      isTransientCurrent,
      targetRoute: route,
      poppedRoutes: collectPoppedRoutes(hostStack),
      willShrinkStack: true,
    });
    dispatchHostWorkspacePopTo(route, hostStack, navigation);
    return;
  }

  applyFocusedHostWorkspaceRoute({
    route,
    deps,
    history,
    pushRoute,
    recordHistory,
    isTransientCurrent,
    focusedChain,
    hostStack,
  });
}

function flushPendingIntent(): void {
  const navigation = rootNavigationRef?.current;
  if (!pendingIntent || !navigation?.isReady()) return;

  const intent = pendingIntent;
  pendingIntent = null;
  applyWorkspaceRoute(intent, navigation);
}

export function registerWorkspaceRouteNavigationRef(
  ref: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>,
): () => void {
  rootNavigationRef = ref;
  const unsubscribeReady = ref.addListener("ready", flushPendingIntent);
  const unsubscribeState = ref.addListener("state", () => {
    const navigation = ref.current;
    if (!navigation?.isReady()) {
      return;
    }
    handleWorkspaceHistoryStateChange({
      stackDepth: getCurrentStackDepth(navigation.getRootState()),
      isFocusedOnWorkspace: readFocusedWorkspaceSelectionFromNavigation(navigation) !== null,
    });
  });
  const detachHistory = attachWorkspaceRouteHistoryNavigator({
    navigateToWorkspaceWithoutHistory: (route) => {
      pendingIntent = {
        route,
        deps: defaultNavigateToHostWorkspaceRouteDeps,
        recordHistory: false,
      };
      flushPendingIntent();
    },
    pushRoute: (route) => {
      defaultNavigateToHostWorkspaceRouteDeps.push(route);
    },
    replaceRoute: (route) => {
      defaultNavigateToHostWorkspaceRouteDeps.replace(route);
    },
    goBackInNavigator: () => {
      ref.current?.goBack();
    },
    isFocusedOnWorkspace: () => readFocusedWorkspaceSelectionFromNavigation(ref.current) !== null,
    getCurrentStackDepth: () => getCurrentStackDepth(ref.current?.getRootState()),
    getUnderlyingRoutePath: () => getUnderlyingRoutePathFromState(ref.current?.getRootState()),
  });
  flushPendingIntent();
  return () => {
    unsubscribeReady();
    unsubscribeState();
    detachHistory();
    if (rootNavigationRef === ref) {
      rootNavigationRef = null;
    }
  };
}

/**
 * The workspace on screen right now, read from the focused route, or null on any other screen
 * (Settings, New workspace, ...). Unlike a component's last render, it stays correct for work that
 * finishes after the screen that started it is gone.
 */
export function getFocusedWorkspaceSelection(): { serverId: string; workspaceId: string } | null {
  return readFocusedWorkspaceSelectionFromNavigation(rootNavigationRef?.current);
}

export function navigateToHostWorkspaceRoute(
  route: string,
  deps: NavigateToHostWorkspaceRouteDeps = defaultNavigateToHostWorkspaceRouteDeps,
): void {
  pendingIntent = { route, deps, recordHistory: true };
  flushPendingIntent();
}

export function goBackFromWorkspaceRoute(): boolean {
  return goBackWorkspaceRouteHistory();
}

export function resetWorkspaceRouteNavigationHistory(): void {
  resetWorkspaceRouteHistory();
}
