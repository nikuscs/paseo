import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebPopStateGuard } from "@/navigation/route-leave-guard/index.web";
import {
  createWebWorkspaceHistory,
  type WebWorkspaceHistoryWindowLike,
  type WorkspaceHistoryNavigator,
} from "./index.web";

interface FakeHistoryEntry {
  state: unknown;
  url: string;
}

function splitUrl(url: string): { pathname: string; search: string; hash: string } {
  const hashIndex = url.indexOf("#");
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const queryIndex = withoutHash.indexOf("?");
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex) : "";
  const pathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  return { pathname: pathname || "/", search, hash };
}

function createFakeBrowserWindow(initialUrl: string, initialState: unknown = { id: "init-0" }) {
  let entries: FakeHistoryEntry[] = [{ state: initialState, url: initialUrl }];
  let index = 0;
  const listeners: Array<(event: PopStateEvent) => void> = [];

  function current(): FakeHistoryEntry {
    return entries[index] ?? { state: null, url: "/" };
  }

  function dispatchPopState(state: unknown) {
    let stopped = false;
    const event = {
      state,
      stopImmediatePropagation() {
        stopped = true;
      },
    } as unknown as PopStateEvent;
    for (const listener of listeners.slice()) {
      if (stopped) break;
      listener(event);
    }
    return { stopped };
  }

  const win: WebWorkspaceHistoryWindowLike = {
    location: {
      get pathname() {
        return splitUrl(current().url).pathname;
      },
      get search() {
        return splitUrl(current().url).search;
      },
      get hash() {
        return splitUrl(current().url).hash;
      },
    },
    history: {
      get state() {
        return current().state;
      },
      pushState(state, _unused, url) {
        const nextUrl = typeof url === "string" ? url : String(url ?? current().url);
        entries = entries.slice(0, index + 1);
        entries.push({ state, url: nextUrl });
        index = entries.length - 1;
      },
      replaceState(state, _unused, url) {
        const nextUrl = typeof url === "string" ? url : String(url ?? current().url);
        entries[index] = { state, url: nextUrl };
      },
      go(delta = 0) {
        const nextIndex = index + delta;
        if (nextIndex < 0 || nextIndex >= entries.length || nextIndex === index) return;
        index = nextIndex;
        dispatchPopState(current().state);
      },
    },
    addEventListener(_type, listener) {
      listeners.push(listener);
    },
    removeEventListener(_type, listener) {
      const idx = listeners.indexOf(listener);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    dispatchEvent(event) {
      dispatchPopState((event as PopStateEvent).state);
      return true;
    },
  };

  return {
    win,
    getUrl: () => current().url,
    getEntries: () => entries.map((entry) => entry.url),
    getIndex: () => index,
    simulateBack() {
      if (index === 0) return { moved: false, stopped: false };
      index -= 1;
      return { moved: true, ...dispatchPopState(current().state) };
    },
    simulateForward() {
      if (index >= entries.length - 1) return { moved: false, stopped: false };
      index += 1;
      return { moved: true, ...dispatchPopState(current().state) };
    },
  };
}

function createFakeExpoMemoryHistory(win: WebWorkspaceHistoryWindowLike) {
  let pendingGoCount = 0;
  const externalPopState = vi.fn();
  const listenHandler = (event: PopStateEvent) => {
    if (pendingGoCount > 0) return;
    externalPopState(event);
  };
  win.addEventListener("popstate", listenHandler);

  return {
    externalPopState,
    simulatePopSync(nextUrl: string): boolean {
      let goAcked = false;
      pendingGoCount += 1;
      const onPopState = () => {
        goAcked = true;
        pendingGoCount -= 1;
        win.removeEventListener("popstate", onPopState);
      };
      win.addEventListener("popstate", onPopState);
      win.history.go(-1);
      if (!goAcked) {
        pendingGoCount -= 1;
        win.removeEventListener("popstate", onPopState);
      }
      win.history.replaceState({ id: "expo-replaced" }, "", nextUrl);
      return goAcked;
    },
    dispose() {
      win.removeEventListener("popstate", listenHandler);
    },
  };
}

describe("createWebWorkspaceHistory", () => {
  const disposables: Array<() => void> = [];

  afterEach(() => {
    while (disposables.length > 0) disposables.pop()?.();
  });

  it("navigates workspace A -> workspace B -> browser Back returns to A and Forward returns to B without remounting", () => {
    const fake = createFakeBrowserWindow("/h/server-1/workspace/workspace-a");
    const history = createWebWorkspaceHistory(fake.win);
    history.install();
    disposables.push(() => history.dispose());

    const expoHistory = createFakeExpoMemoryHistory(fake.win);
    disposables.push(() => expoHistory.dispose());

    let currentRoute = "/h/server-1/workspace/workspace-a";
    const navigator: WorkspaceHistoryNavigator = {
      navigateToWorkspaceWithoutHistory(route) {
        history.suppressNextWorkspaceSync({ targetRoute: route, willShrinkStack: false });
        currentRoute = route;
        fake.win.history.replaceState({ id: "expo-sync" }, "", route);
      },
      pushRoute: vi.fn(),
      goBackInNavigator: vi.fn(),
      isFocusedOnWorkspace: () => currentRoute.includes("/workspace/"),
      matchesUnderlyingPathname: () => false,
    };
    disposables.push(history.attachNavigator(navigator));

    history.recordWorkspaceNavigation({
      targetRoute: "/h/server-1/workspace/workspace-b",
      willShrinkStack: false,
    });
    currentRoute = "/h/server-1/workspace/workspace-b";
    fake.win.history.replaceState({ id: "init-0" }, "", "/h/server-1/workspace/workspace-b");

    expect(fake.getEntries()).toEqual([
      "/h/server-1/workspace/workspace-a",
      "/h/server-1/workspace/workspace-b",
    ]);
    expect(fake.getIndex()).toBe(1);

    expect(fake.simulateBack()).toEqual({ moved: true, stopped: true });
    expect(currentRoute).toBe("/h/server-1/workspace/workspace-a");
    expect(fake.getUrl()).toBe("/h/server-1/workspace/workspace-a");
    expect(fake.getIndex()).toBe(0);

    expect(fake.simulateForward()).toEqual({ moved: true, stopped: true });
    expect(currentRoute).toBe("/h/server-1/workspace/workspace-b");
    expect(fake.getUrl()).toBe("/h/server-1/workspace/workspace-b");
    expect(fake.getIndex()).toBe(1);
    expect(expoHistory.externalPopState).not.toHaveBeenCalled();
  });

  it("navigates Workspace A -> Settings -> Workspace B -> Back returns to Settings -> Back returns to A", () => {
    const fake = createFakeBrowserWindow("/h/server-1/workspace/workspace-a");
    const history = createWebWorkspaceHistory(fake.win);
    history.install();
    disposables.push(() => history.dispose());

    const expoHistory = createFakeExpoMemoryHistory(fake.win);
    disposables.push(() => expoHistory.dispose());

    let stack: string[] = ["/h/server-1/workspace/workspace-a"];
    const navigator: WorkspaceHistoryNavigator = {
      navigateToWorkspaceWithoutHistory(route) {
        const willShrinkStack = stack.length > 1;
        history.suppressNextWorkspaceSync({ targetRoute: route, willShrinkStack });
        stack = [route];
        if (willShrinkStack) {
          expoHistory.simulatePopSync(`${route}?pop=true`);
        } else {
          fake.win.history.replaceState({ id: "expo-sync" }, "", route);
        }
      },
      pushRoute(route) {
        stack = [...stack, route];
        fake.win.history.pushState({ id: "expo-push" }, "", route);
      },
      goBackInNavigator: vi.fn(),
      isFocusedOnWorkspace: () => (stack[stack.length - 1] ?? "").includes("/workspace/"),
      matchesUnderlyingPathname: () => false,
    };
    disposables.push(history.attachNavigator(navigator));

    stack = ["/h/server-1/workspace/workspace-a", "/settings/general"];
    fake.win.history.pushState({ id: "settings-1" }, "", "/settings/general");

    history.recordWorkspaceNavigation({
      targetRoute: "/h/server-1/workspace/workspace-b",
      willShrinkStack: true,
    });
    stack = ["/h/server-1/workspace/workspace-b"];
    expect(expoHistory.simulatePopSync("/h/server-1/workspace/workspace-b?pop=true")).toBe(true);

    expect(fake.getEntries()).toEqual([
      "/h/server-1/workspace/workspace-a",
      "/settings/general",
      "/h/server-1/workspace/workspace-b",
    ]);
    expect(fake.getIndex()).toBe(2);

    expect(fake.simulateBack()).toEqual({ moved: true, stopped: true });
    expect(stack).toEqual(["/h/server-1/workspace/workspace-b", "/settings/general"]);
    expect(fake.getIndex()).toBe(1);

    expect(fake.simulateBack()).toEqual({ moved: true, stopped: true });
    expect(stack).toEqual(["/h/server-1/workspace/workspace-a"]);
    expect(fake.getIndex()).toBe(0);
    expect(expoHistory.externalPopState).not.toHaveBeenCalled();
  });

  it("pops back cleanly to a cold Settings screen mounted underneath the workspace", () => {
    const fake = createFakeBrowserWindow("/settings/general");
    const history = createWebWorkspaceHistory(fake.win);
    history.install();
    disposables.push(() => history.dispose());

    const expoHistory = createFakeExpoMemoryHistory(fake.win);
    disposables.push(() => expoHistory.dispose());

    let stack: string[] = ["/settings/general", "/h/server-1/workspace/workspace-a"];
    fake.win.history.pushState({ id: "ws-pushed" }, "", "/h/server-1/workspace/workspace-a");

    const goBackInNavigator = vi.fn(() => {
      stack = stack.slice(0, -1);
      expoHistory.simulatePopSync("/settings/general");
    });

    const navigator: WorkspaceHistoryNavigator = {
      navigateToWorkspaceWithoutHistory: vi.fn(),
      pushRoute: vi.fn(),
      goBackInNavigator,
      isFocusedOnWorkspace: () => (stack[stack.length - 1] ?? "").includes("/workspace/"),
      matchesUnderlyingPathname: (pathname) => stack[stack.length - 2] === pathname,
    };
    disposables.push(history.attachNavigator(navigator));

    expect(fake.simulateBack()).toEqual({ moved: true, stopped: true });
    expect(goBackInNavigator).toHaveBeenCalledTimes(1);
    expect(stack).toEqual(["/settings/general"]);
    expect(fake.getUrl()).toBe("/settings/general");
    expect(fake.getIndex()).toBe(0);
  });

  it("does not trigger a dirty route-leave guard when acknowledging Expo Router's suppressed history.go(-1)", () => {
    const fake = createFakeBrowserWindow("/h/server-1/workspace/workspace-a");
    const leaveGuard = createWebPopStateGuard(fake.win);
    leaveGuard.install();
    disposables.push(() => leaveGuard.dispose());

    const history = createWebWorkspaceHistory(fake.win);
    history.install();
    disposables.push(() => history.dispose());

    const expoHistory = createFakeExpoMemoryHistory(fake.win);
    disposables.push(() => expoHistory.dispose());

    fake.win.history.pushState({ id: "settings-1" }, "", "/settings/general");
    const confirmDiscard = vi.fn(async () => false);
    disposables.push(leaveGuard.register({ isDirty: () => true, confirmDiscard }));

    history.recordWorkspaceNavigation({
      targetRoute: "/h/server-1/workspace/workspace-b",
      willShrinkStack: true,
    });
    expect(expoHistory.simulatePopSync("/h/server-1/workspace/workspace-b?pop=true")).toBe(true);
    expect(confirmDiscard).not.toHaveBeenCalled();
    expect(expoHistory.externalPopState).not.toHaveBeenCalled();
    expect(fake.getIndex()).toBe(2);
  });

  it("navigates Workspace A -> plugin screen -> Workspace B -> Back returns to plugin screen -> Back returns to A", () => {
    const fake = createFakeBrowserWindow("/h/server-1/workspace/workspace-a");
    const history = createWebWorkspaceHistory(fake.win);
    history.install();
    disposables.push(() => history.dispose());

    const expoHistory = createFakeExpoMemoryHistory(fake.win);
    disposables.push(() => expoHistory.dispose());

    let stack: string[] = ["/h/server-1/workspace/workspace-a"];
    const navigator: WorkspaceHistoryNavigator = {
      navigateToWorkspaceWithoutHistory(route) {
        const willShrinkStack = stack.length > 1;
        history.suppressNextWorkspaceSync({ targetRoute: route, willShrinkStack });
        stack = [route];
        if (willShrinkStack) {
          expoHistory.simulatePopSync(`${route}?pop=true`);
        } else {
          fake.win.history.replaceState({ id: "expo-sync" }, "", route);
        }
      },
      pushRoute(route) {
        stack = [...stack, route];
        fake.win.history.pushState({ id: "expo-push" }, "", route);
      },
      goBackInNavigator: vi.fn(),
      isFocusedOnWorkspace: () => (stack[stack.length - 1] ?? "").includes("/workspace/"),
      matchesUnderlyingPathname: () => false,
    };
    disposables.push(history.attachNavigator(navigator));

    stack = [
      "/h/server-1/workspace/workspace-a",
      "/h/server-1/plugin/bots/screen/bot-2?botId=bot-2",
    ];
    fake.win.history.pushState(
      { id: "plugin-1" },
      "",
      "/h/server-1/plugin/bots/screen/bot-2?botId=bot-2",
    );

    history.recordWorkspaceNavigation({
      targetRoute: "/h/server-1/workspace/workspace-b",
      willShrinkStack: true,
    });
    stack = ["/h/server-1/workspace/workspace-b"];
    expect(expoHistory.simulatePopSync("/h/server-1/workspace/workspace-b")).toBe(true);

    expect(fake.simulateBack()).toEqual({ moved: true, stopped: true });
    expect(stack).toEqual([
      "/h/server-1/workspace/workspace-b",
      "/h/server-1/plugin/bots/screen/bot-2?botId=bot-2",
    ]);

    expect(fake.simulateBack()).toEqual({ moved: true, stopped: true });
    expect(stack).toEqual(["/h/server-1/workspace/workspace-a"]);
    expect(expoHistory.externalPopState).not.toHaveBeenCalled();
  });
});
