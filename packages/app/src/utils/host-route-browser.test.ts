import { afterEach, describe, expect, it, vi } from "vitest";
import {
  replaceBrowserRouteWithCanonicalHostWorkspaceRoute,
  stripHostWorkspaceRouteEchoSearchFromBrowserUrl,
} from "./host-route-browser";

describe("host-route-browser", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  function installFakeWindow(input: {
    pathname: string;
    search?: string;
    hash?: string;
    state: unknown;
  }) {
    const replaceState = vi.fn();
    Object.defineProperty(globalThis, "window", {
      value: {
        location: {
          pathname: input.pathname,
          search: input.search ?? "",
          hash: input.hash ?? "",
        },
        history: {
          state: input.state,
          replaceState,
        },
      },
      configurable: true,
      writable: true,
    });
    return { replaceState };
  }

  it("preserves window.history.state when stripping echo search params", () => {
    const state = { id: "entry-1", __paseoWorkspaceHistory: true };
    const { replaceState } = installFakeWindow({
      pathname: "/h/server-1/workspace/workspace-a",
      search: "?pop=true&serverId=server-1",
      state,
    });

    stripHostWorkspaceRouteEchoSearchFromBrowserUrl();

    expect(replaceState).toHaveBeenCalledWith(state, "", "/h/server-1/workspace/workspace-a");
  });

  it("preserves window.history.state when replacing with a canonical workspace route", () => {
    const state = { id: "entry-2" };
    const { replaceState } = installFakeWindow({
      pathname: "/h/server-1/workspace/workspace-a",
      search: "?open=agent%3Aagent-1",
      state,
    });

    replaceBrowserRouteWithCanonicalHostWorkspaceRoute("/h/server-1/workspace/workspace-a");

    expect(replaceState).toHaveBeenCalledWith(state, "", "/h/server-1/workspace/workspace-a");
  });
});
