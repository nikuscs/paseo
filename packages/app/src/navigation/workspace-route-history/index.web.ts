import {
  parseHostWorkspaceRouteFromPathname,
  stripHostWorkspaceRouteEchoSearch,
} from "@/utils/host-routes";
import type {
  WorkspaceHistoryNavigator,
  WorkspaceHistoryRecorder,
  WorkspaceHistorySyncInput,
} from "./index";

export type {
  WorkspaceHistoryNavigator,
  WorkspaceHistoryRecorder,
  WorkspaceHistorySyncInput,
} from "./index";

export const isWorkspaceRouteHistorySupported = true;

const PENDING_SYNC_TIMEOUT_MS = 500;

export interface WebWorkspaceHistoryWindowLike {
  location: { readonly pathname: string; readonly search: string; readonly hash: string };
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

export interface WebWorkspaceHistoryController extends WorkspaceHistoryRecorder {
  install(): void;
  attachNavigator(navigator: WorkspaceHistoryNavigator): () => void;
  dispose(): void;
}

interface PendingHistorySync {
  expectGo: boolean;
  expectPush: boolean;
  targetPathname: string;
  timer: ReturnType<typeof setTimeout>;
}

function createPopStateEvent(state: unknown): PopStateEvent {
  if (typeof PopStateEvent === "function") return new PopStateEvent("popstate", { state });
  const event = new Event("popstate") as PopStateEvent;
  Object.defineProperty(event, "state", { value: state });
  return event;
}

function normalizePathname(url: string | URL | null | undefined, fallbackPathname = "/"): string {
  let raw = fallbackPathname;
  if (url instanceof URL) raw = url.pathname;
  else if (typeof url === "string" && url.length > 0) raw = url;
  let pathname = raw;
  try {
    pathname = new URL(raw, "http://paseo.local").pathname;
  } catch {
    pathname = raw.split(/[?#]/, 1)[0] ?? fallbackPathname;
  }
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

/**
 * Coordinates browser history with Paseo's single-mounted WorkspaceDeck on web and Electron.
 *
 * Workspace switches reuse one mounted screen via POP_TO / dismissTo, making Expo Router's
 * useLinking call replaceState or history.go(-k) + replaceState. This controller pushes real
 * history entries for workspace navigations, absorbs Expo Router's follow-up sync mutations, and
 * handles popstate back/forward without remounting the workspace deck.
 */
export function createWebWorkspaceHistory(
  win: WebWorkspaceHistoryWindowLike,
): WebWorkspaceHistoryController {
  let installed = false;
  let navigator: WorkspaceHistoryNavigator | null = null;
  let pendingSyncs: PendingHistorySync[] = [];
  let isAcknowledgingSuppressedGo = false;
  let entrySequence = 0;

  let origPushState: WebWorkspaceHistoryWindowLike["history"]["pushState"] | null = null;
  let origReplaceState: WebWorkspaceHistoryWindowLike["history"]["replaceState"] | null = null;
  let origGo: WebWorkspaceHistoryWindowLike["history"]["go"] | null = null;

  function enqueueSync(expectGo: boolean, expectPush: boolean, targetRoute: string): void {
    const entry: PendingHistorySync = {
      expectGo,
      expectPush,
      targetPathname: normalizePathname(targetRoute),
      timer: setTimeout(() => {
        const index = pendingSyncs.indexOf(entry);
        if (index >= 0) pendingSyncs.splice(index, 1);
      }, PENDING_SYNC_TIMEOUT_MS),
    };
    pendingSyncs.push(entry);
  }

  function consumeSync(expectPush: boolean, url: string | URL | null | undefined): boolean {
    const pathname = normalizePathname(url, win.location.pathname);
    const matchIndex = pendingSyncs.findIndex(
      (entry) => entry.expectPush === expectPush && entry.targetPathname === pathname,
    );
    if (matchIndex < 0) return false;
    for (const entry of pendingSyncs.splice(0, matchIndex + 1)) clearTimeout(entry.timer);
    return true;
  }

  function handlePopState(event: PopStateEvent): void {
    if (isAcknowledgingSuppressedGo || !navigator) return;

    const destRoute = stripHostWorkspaceRouteEchoSearch(
      `${win.location.pathname}${win.location.search}${win.location.hash}`,
    );
    if (parseHostWorkspaceRouteFromPathname(destRoute)) {
      event.stopImmediatePropagation();
      navigator.navigateToWorkspaceWithoutHistory(destRoute);
      return;
    }

    if (!navigator.isFocusedOnWorkspace()) return;

    event.stopImmediatePropagation();
    if (navigator.matchesUnderlyingPathname(normalizePathname(destRoute))) {
      enqueueSync(true, false, destRoute);
      navigator.goBackInNavigator();
      return;
    }
    enqueueSync(false, true, destRoute);
    navigator.pushRoute(destRoute);
  }

  return {
    install() {
      if (installed) return;
      installed = true;
      origPushState = win.history.pushState;
      origReplaceState = win.history.replaceState;
      origGo = win.history.go;

      win.history.pushState = (data, unused, url) => {
        if (consumeSync(true, url)) return;
        origPushState?.call(win.history, data, unused, url);
      };
      win.history.replaceState = (data, unused, url) => {
        if (consumeSync(false, url)) return;
        origReplaceState?.call(win.history, data, unused, url);
      };
      win.history.go = (delta) => {
        const goEntry =
          typeof delta === "number" && delta < 0 ? pendingSyncs.find((e) => e.expectGo) : undefined;
        if (goEntry) {
          goEntry.expectGo = false;
          // Settle createMemoryHistory.go's one-shot popstate listener immediately without
          // moving the browser cursor or waiting for its 100ms fallback timer.
          isAcknowledgingSuppressedGo = true;
          try {
            win.dispatchEvent(createPopStateEvent(win.history.state));
          } finally {
            isAcknowledgingSuppressedGo = false;
          }
          return;
        }
        origGo?.call(win.history, delta);
      };
      win.addEventListener("popstate", handlePopState);
    },

    attachNavigator(nextNavigator) {
      navigator = nextNavigator;
      return () => {
        if (navigator === nextNavigator) navigator = null;
      };
    },

    recordWorkspaceNavigation({ targetRoute, willShrinkStack }: WorkspaceHistorySyncInput) {
      if (!installed) return;
      const canonicalRoute = stripHostWorkspaceRouteEchoSearch(targetRoute);
      entrySequence += 1;
      origPushState?.call(
        win.history,
        { id: `paseo-ws-${entrySequence}`, __paseoWorkspaceHistory: true },
        "",
        canonicalRoute,
      );
      enqueueSync(willShrinkStack, false, canonicalRoute);
    },

    suppressNextWorkspaceSync({ targetRoute, willShrinkStack }: WorkspaceHistorySyncInput) {
      if (!installed) return;
      enqueueSync(willShrinkStack, false, stripHostWorkspaceRouteEchoSearch(targetRoute));
    },

    dispose() {
      if (!installed) return;
      installed = false;
      navigator = null;
      for (const entry of pendingSyncs) clearTimeout(entry.timer);
      pendingSyncs = [];
      isAcknowledgingSuppressedGo = false;
      win.removeEventListener("popstate", handlePopState);
      if (origPushState) win.history.pushState = origPushState;
      if (origReplaceState) win.history.replaceState = origReplaceState;
      if (origGo) win.history.go = origGo;
      origPushState = null;
      origReplaceState = null;
      origGo = null;
    },
  };
}

let sharedController: WebWorkspaceHistoryController | null = null;

function getSharedController(): WebWorkspaceHistoryController | null {
  if (typeof window === "undefined") return null;
  if (!sharedController) sharedController = createWebWorkspaceHistory(window);
  return sharedController;
}

export function installWorkspaceRouteHistory(): void {
  getSharedController()?.install();
}

export function attachWorkspaceRouteHistoryNavigator(
  navigator: WorkspaceHistoryNavigator,
): () => void {
  const controller = getSharedController();
  if (!controller) return () => {};
  controller.install();
  return controller.attachNavigator(navigator);
}

export function recordWorkspaceRouteHistory(input: WorkspaceHistorySyncInput): void {
  getSharedController()?.recordWorkspaceNavigation(input);
}

export function suppressNextWorkspaceHistorySync(input: WorkspaceHistorySyncInput): void {
  getSharedController()?.suppressNextWorkspaceSync(input);
}
