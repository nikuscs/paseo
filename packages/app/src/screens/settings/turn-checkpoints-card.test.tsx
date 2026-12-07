import { JSDOM } from "jsdom";
import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TurnCheckpointsRow } from "./turn-checkpoints-card";

const host = vi.hoisted(() => ({
  config: { turnCheckpoints: true } as { turnCheckpoints?: boolean },
  patchConfig: vi.fn(async (patch: { turnCheckpoints: boolean }) => patch),
  onSwitchChange: null as ((next: boolean) => void) | null,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/use-daemon-config", () => ({
  useDaemonConfig: () => ({ config: host.config, isLoading: false, patchConfig: host.patchConfig }),
}));
vi.mock("@/runtime/host-features", () => ({
  useHostFeature: (_serverId: string, feature: string) => feature === "checkoutTurns",
}));
vi.mock("@/runtime/host-runtime", () => ({
  useHostRuntimeIsConnected: () => true,
}));
vi.mock("@/components/settings", () => ({
  SettingsInfoTip: () => null,
  SettingsRow: ({ children, testID }: { children: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
vi.mock("@/components/ui/switch", () => ({
  Switch: ({
    value,
    onValueChange,
    testID,
  }: {
    value: boolean;
    onValueChange: (next: boolean) => void;
    testID?: string;
  }) => {
    host.onSwitchChange = onValueChange;
    return <span aria-checked={value} data-testid={testID} />;
  },
}));

let root: Root | null = null;
let queryClient: QueryClient | null = null;

beforeEach(() => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("HTMLElement", dom.window.HTMLElement);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  queryClient?.clear();
  host.patchConfig.mockClear();
  vi.unstubAllGlobals();
});

function mount(): HTMLElement {
  queryClient = new QueryClient();
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const client = queryClient;
  act(() =>
    root?.render(
      <QueryClientProvider client={client}>
        <TurnCheckpointsRow serverId="srv-1" />
      </QueryClientProvider>,
    ),
  );
  return container;
}

describe("TurnCheckpointsRow", () => {
  it("shows snapshots on unless the host config turns them off", async () => {
    host.config = {};
    const container = mount();
    const toggle = container.querySelector('[data-testid="host-page-turn-checkpoints-switch"]');
    expect(toggle?.getAttribute("aria-checked")).toBe("true");
  });

  it("turns snapshots off through the daemon config", async () => {
    host.config = { turnCheckpoints: true };
    mount();
    await act(async () => {
      host.onSwitchChange?.(false);
      // Let the mutation settle and TanStack flush its timer-batched notifications.
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(host.patchConfig).toHaveBeenCalledWith({ turnCheckpoints: false });
  });
});
