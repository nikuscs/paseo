import {
  parseHostWorkspaceRouteFromPathname,
  stripHostWorkspaceRouteEchoSearch,
} from "@/utils/host-routes";
import type {
  WorkspaceHistoryNavigator,
  WorkspaceHistoryRecordInput,
  WorkspaceHistoryStateSnapshot,
  WorkspaceHistorySyncInput,
  WorkspaceRouteHistoryController,
} from "./types";

export type {
  WorkspaceHistoryNavigator,
  WorkspaceHistoryRecordInput,
  WorkspaceHistoryStateSnapshot,
  WorkspaceHistorySyncInput,
  WorkspaceRouteHistoryController,
} from "./types";

const PENDING_SYNC_TIMEOUT_MS = 500;

export interface WebWorkspaceHistoryWindowLike {
  location: {
    readonly pathname: string;
    readonly search: string;
    readonly hash: string;
  };
  history: {
    readonly state: unknown;
    pushState(data: unknown, unused: string, url?: string | URL | null): void;
    replaceState(data: unknown, unused: string, url?: string | URL | null): void;
    go(delta?: number): void;
  };
  addEventListener(type: "popstate", listener: (event: PopStateEvent) => void): void;
  removeEventListener(type: "popstate", listener: (event: PopStateEvent) => void): void;
  dispatchEvent(event: Event): boolean;
}

interface PendingHistorySync {
  expectGo: boolean;
  expectPush: boolean;
  targetPathname: string;
  timer: ReturnType<typeof setTimeout>;
}

function createPopStateEvent(state: unknown): PopStateEvent {
  if (typeof PopStateEvent === "function") {
    return new PopStateEvent("popstate", { state });
  }
  const event = new Event("popstate") as PopStateEvent;
  Object.defineProperty(event, "state", { value: state });
  return event;
}

function normalizePathname(route: string): string {
  const queryIndex = route.indexOf("?");
  const hashIndex = route.indexOf("#");
  let end = route.length;
  if (queryIndex >= 0 && queryIndex < end) end = queryIndex;
  if (hashIndex >= 0 && hashIndex < end) end = hashIndex;
  const pathname = route.slice(0, end);
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

function extractPathnameFromHistoryUrl(
  url: string | URL | null | undefined,
  fallbackPathname: string,
): string {
  if (url instanceof URL) {
    return normalizePathname(url.pathname);
  }
  if (typeof url !== "string" || url.length === 0) {
    return normalizePathname(fallbackPathname);
  }
  if (url.startsWith("http://") || url.startsWith("https://")) {
    try {
      return normalizePathname(new URL(url).pathname);
    } catch {
      return normalizePathname(fallbackPathname);
    }
  }
  return normalizePathname(url);
}

function readWindowRoute(win: WebWorkspaceHistoryWindowLike): string {
  return `${win.location.pathname}${win.location.search}${win.location.hash}`;
}

/**
 * Coordinates browser history with Paseo's single-mounted workspace screen on web and Electron.
 *
 * Workspace switches reuse one mounted `WorkspaceDeck` via `POP_TO` / `dismissTo`, which causes
 * Expo Router's `useLinking` to call `history.replaceState` or `history.go(-k)` + `replaceState`
 * instead of pushing a browser history entry. This controller pushes real history entries for
 * workspace navigations, absorbs Expo Router's follow-up sync mutations for those dispatches, and
 * handles `popstate` back/forward transitions without remounting the workspace deck.
 */
export function createWebWorkspaceHistory(
  win: WebWorkspaceHistoryWindowLike,
): WorkspaceRouteHistoryController {
  let installed = false;
  let navigator: WorkspaceHistoryNavigator | null = null;
  let pendingSyncs: PendingHistorySync[] = [];
  let isAcknowledgingSuppressedGo = false;
  let entrySequence = 0;

  let origPushState: WebWorkspaceHistoryWindowLike["history"]["pushState"] | null = null;
  let origReplaceState: WebWorkspaceHistoryWindowLike["history"]["replaceState"] | null = null;
  let origGo: WebWorkspaceHistoryWindowLike["history"]["go"] | null = null;

  function nextEntryId(): string {
    entrySequence += 1;
    return `paseo-ws-${entrySequence}`;
  }

  function clearAllPendingSyncs(): void {
    for (const entry of pendingSyncs) {
      clearTimeout(entry.timer);
    }
    pendingSyncs = [];
  }

  function removePendingSync(target: PendingHistorySync): void {
    const index = pendingSyncs.indexOf(target);
    if (index >= 0) {
      clearTimeout(target.timer);
      pendingSyncs.splice(index, 1);
    }
  }

  function enqueuePendingSync(input: {
    expectGo: boolean;
    expectPush: boolean;
    targetRoute: string;
  }): void {
    const targetPathname = normalizePathname(input.targetRoute);
    const entry: PendingHistorySync = {
      expectGo: input.expectGo,
      expectPush: input.expectPush,
      targetPathname,
      timer: setTimeout(() => {
        removePendingSync(entry);
      }, PENDING_SYNC_TIMEOUT_MS),
    };
    pendingSyncs.push(entry);
  }

  function consumeMatchingPendingSync(options: {
    expectPush: boolean;
    urlPathname: string;
  }): boolean {
    const matchIndex = pendingSyncs.findIndex(
      (entry) =>
        entry.expectPush === options.expectPush && entry.targetPathname === options.urlPathname,
    );
    if (matchIndex < 0) {
      return false;
    }
    const consumed = pendingSyncs.splice(0, matchIndex + 1);
    for (const entry of consumed) {
      clearTimeout(entry.timer);
    }
    return true;
  }

  function handlePopState(event: PopStateEvent): void {
    if (isAcknowledgingSuppressedGo || !navigator) {
      return;
    }

    const destRoute = stripHostWorkspaceRouteEchoSearch(readWindowRoute(win));
    if (parseHostWorkspaceRouteFromPathname(destRoute)) {
      event.stopImmediatePropagation();
      navigator.navigateToWorkspaceWithoutHistory(destRoute);
      return;
    }

    if (!navigator.isFocusedOnWorkspace()) {
      return;
    }

    const destPathname = normalizePathname(destRoute);
    const underlying = navigator.getUnderlyingRoutePath();
    if (underlying !== null && normalizePathname(underlying) === destPathname) {
      event.stopImmediatePropagation();
      enqueuePendingSync({ expectGo: true, expectPush: false, targetRoute: destRoute });
      navigator.goBackInNavigator();
      return;
    }

    event.stopImmediatePropagation();
    enqueuePendingSync({ expectGo: false, expectPush: true, targetRoute: destRoute });
    navigator.pushRoute(destRoute);
  }

  return {
    install() {
      if (installed) {
        return;
      }
      installed = true;

      origPushState = win.history.pushState;
      origReplaceState = win.history.replaceState;
      origGo = win.history.go;

      win.history.pushState = (data, unused, url) => {
        const urlPathname = extractPathnameFromHistoryUrl(url, win.location.pathname);
        if (consumeMatchingPendingSync({ expectPush: true, urlPathname })) {
          return;
        }
        origPushState?.call(win.history, data, unused, url);
      };

      win.history.replaceState = (data, unused, url) => {
        const urlPathname = extractPathnameFromHistoryUrl(url, win.location.pathname);
        if (consumeMatchingPendingSync({ expectPush: false, urlPathname })) {
          return;
        }
        origReplaceState?.call(win.history, data, unused, url);
      };

      win.history.go = (delta) => {
        if (typeof delta === "number" && delta < 0) {
          const goEntry = pendingSyncs.find((entry) => entry.expectGo);
          if (goEntry) {
            goEntry.expectGo = false;
            // Expo Router's createMemoryHistory.go registers a one-shot popstate listener and
            // waits up to 100ms for it. Acknowledging on the current state settles it immediately
            // without moving the browser's real history cursor or leaking the listener.
            isAcknowledgingSuppressedGo = true;
            try {
              win.dispatchEvent(createPopStateEvent(win.history.state));
            } finally {
              isAcknowledgingSuppressedGo = false;
            }
            return;
          }
        }
        origGo?.call(win.history, delta);
      };

      win.addEventListener("popstate", handlePopState);
    },

    attachNavigator(nextNavigator) {
      navigator = nextNavigator;
      return () => {
        if (navigator === nextNavigator) {
          navigator = null;
        }
      };
    },

    recordWorkspaceNavigation(input: WorkspaceHistoryRecordInput) {
      if (!installed) {
        return;
      }
      const canonicalRoute = stripHostWorkspaceRouteEchoSearch(input.targetRoute);
      origPushState?.call(
        win.history,
        { id: nextEntryId(), __paseoWorkspaceHistory: true },
        "",
        canonicalRoute,
      );
      enqueuePendingSync({
        expectGo: input.willShrinkStack,
        expectPush: false,
        targetRoute: canonicalRoute,
      });
    },

    suppressNextWorkspaceSync(input: WorkspaceHistorySyncInput) {
      if (!installed) {
        return;
      }
      const canonicalRoute = stripHostWorkspaceRouteEchoSearch(input.targetRoute);
      enqueuePendingSync({
        expectGo: input.willShrinkStack,
        expectPush: false,
        targetRoute: canonicalRoute,
      });
    },

    goBack() {
      if (!installed) {
        return false;
      }
      origGo?.call(win.history, -1);
      return true;
    },

    handleNavigationStateChange(_snapshot: WorkspaceHistoryStateSnapshot) {},

    reset() {
      clearAllPendingSyncs();
      isAcknowledgingSuppressedGo = false;
    },

    dispose() {
      if (!installed) {
        return;
      }
      installed = false;
      navigator = null;
      clearAllPendingSyncs();
      isAcknowledgingSuppressedGo = false;
      win.removeEventListener("popstate", handlePopState);
      if (origPushState) {
        win.history.pushState = origPushState;
        origPushState = null;
      }
      if (origReplaceState) {
        win.history.replaceState = origReplaceState;
        origReplaceState = null;
      }
      if (origGo) {
        win.history.go = origGo;
        origGo = null;
      }
    },
  };
}

let sharedController: WorkspaceRouteHistoryController | null = null;

function getSharedController(): WorkspaceRouteHistoryController | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (!sharedController) {
    sharedController = createWebWorkspaceHistory(window);
  }
  return sharedController;
}

export function installWorkspaceRouteHistory(): void {
  getSharedController()?.install();
}

export function attachWorkspaceRouteHistoryNavigator(
  navigator: WorkspaceHistoryNavigator,
): () => void {
  const controller = getSharedController();
  if (!controller) {
    return () => {};
  }
  controller.install();
  return controller.attachNavigator(navigator);
}

export function recordWorkspaceRouteHistory(input: WorkspaceHistoryRecordInput): void {
  getSharedController()?.recordWorkspaceNavigation(input);
}

export function suppressNextWorkspaceHistorySync(input: WorkspaceHistorySyncInput): void {
  getSharedController()?.suppressNextWorkspaceSync(input);
}

export function goBackWorkspaceRouteHistory(): boolean {
  return getSharedController()?.goBack() ?? false;
}

export function handleWorkspaceHistoryStateChange(snapshot: WorkspaceHistoryStateSnapshot): void {
  getSharedController()?.handleNavigationStateChange(snapshot);
}

export function resetWorkspaceRouteHistory(): void {
  sharedController?.reset();
}
