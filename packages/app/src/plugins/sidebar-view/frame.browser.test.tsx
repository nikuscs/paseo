import { PluginTranslationRuntime } from "@getpaseo/plugin/client/host";
import React, { act, useMemo } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import type { HostRegistryStatus, HostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import { pluginRegistry, useHasPendingPluginCatalogs } from "../registry";
import type { InstalledPlugin } from "../types";
import { resolveSidebarView } from "./catalog";
import { SidebarViewFrame } from "./frame";
import { useSidebarViewSelection, type SidebarViewStorage } from "./selection";

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
let root: Root | null = null;
let container: HTMLDivElement | null = null;
let defaultRenders = 0;

function DefaultView() {
  defaultRenders++;
  return <div>Default sidebar</div>;
}

function PluginView() {
  return <div>Stored plugin sidebar</div>;
}

function installedWithView(serverId: string, pluginId: string, viewId: string): InstalledPlugin {
  return {
    id: pluginId,
    serverId,
    clientBundle: serverId,
    lifetime: new AbortController(),
    locale: "en",
    i18n: new PluginTranslationRuntime({ getLocale: () => "en", subscribe: () => () => {} }),
    queryClient: new QueryClient(),
    paseo: {} as InstalledPlugin["paseo"],
    invoke: async () => undefined,
    subscribe: () => {
      throw new Error("Subscriptions are not used here");
    },
    cleanup: () => undefined,
    settingsScreens: [],
    surfaces: [],
    sidebarViews: [{ id: viewId, title: "Workspaces", Component: () => null }],
    sidebarItems: { header: [], footer: [] },
    legacySidebarItems: [],
    workspaceRowBadgeItems: [],
    workspaceHeaderIcons: [],
    filePanels: [],
    composerItems: [],
    composerPillItems: [],
    newWorkspaceItems: [],
    workspacePanels: [],
    commandCenterItems: [],
    clientSlashCommands: [],
    attachmentSources: [],
    themes: [],
    chatFooterItems: [],
    timelineTransformers: [],
    timelineRenderers: [],
    notificationOpenHandlers: [],
    mentionSources: [],
    mentionDecorators: [],
    actions: [],
    keybindings: [],
  };
}

function Sidebar({
  storage,
  installed,
  hostRegistryStatus,
  connections,
}: {
  storage: SidebarViewStorage;
  installed: readonly InstalledPlugin[];
  hostRegistryStatus: HostRegistryStatus;
  connections: ReadonlyMap<string, HostRuntimeConnectionStatus>;
}) {
  const selection = useSidebarViewSelection(storage);
  const catalogsPending = useHasPendingPluginCatalogs(hostRegistryStatus, connections);
  const fallback = useMemo(() => <DefaultView />, []);
  const resolved = resolveSidebarView({
    selection: selection.state,
    installed,
    catalogsPending,
  });
  const view = resolved.status === "plugin" ? <PluginView /> : null;
  return (
    <SidebarViewFrame status={resolved.status} fallback={fallback} reload={selection.reload}>
      {view}
    </SidebarViewFrame>
  );
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  defaultRenders = 0;
  client.clear();
  pluginRegistry.removeHost("host-a");
  pluginRegistry.removeHost("host-b");
});

function deferredStorage() {
  let finishRead: (value: string) => void = () => {
    throw new Error("Read not started");
  };
  const read = new Promise<string>((resolve) => {
    finishRead = resolve;
  });
  const storage: SidebarViewStorage = { getItem: () => read, setItem: async () => {} };
  return { storage, finishRead };
}

function skeletonElement(): Element | null {
  return container?.querySelector('[data-testid="sidebar-agent-list-skeleton"]') ?? null;
}

it("never renders the default before a stored plugin selection is known", async () => {
  const { storage, finishRead } = deferredStorage();
  const plugin = installedWithView("host-a", "example", "workspaces");
  const connections = new Map<string, HostRuntimeConnectionStatus>([["host-a", "online"]]);
  pluginRegistry.setCatalogStatus("host-a", "ready");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <Sidebar
          storage={storage}
          installed={[plugin]}
          hostRegistryStatus="ready"
          connections={connections}
        />
      </QueryClientProvider>,
    ),
  );
  expect(skeletonElement()).not.toBeNull();
  expect(defaultRenders).toBe(0);
  await act(async () => {
    finishRead("example/workspaces");
  });
  await expect.poll(() => container?.textContent).toContain("Stored plugin sidebar");
  expect(skeletonElement()).toBeNull();
  expect(defaultRenders).toBe(0);
});

it("shows the skeleton instead of the built-in list while a selected plugin catalog is loading, then renders the plugin view", async () => {
  const { storage, finishRead } = deferredStorage();
  const plugin = installedWithView("host-a", "example", "workspaces");
  const connections = new Map<string, HostRuntimeConnectionStatus>([["host-a", "online"]]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <Sidebar
          storage={storage}
          installed={[]}
          hostRegistryStatus="ready"
          connections={connections}
        />
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    finishRead("example/workspaces");
  });
  await expect.poll(() => client.getQueryData(["sidebar.view"])).toBe("example/workspaces");
  expect(skeletonElement()).not.toBeNull();
  expect(defaultRenders).toBe(0);

  await act(async () => {
    pluginRegistry.setCatalogStatus("host-a", "ready");
    root?.render(
      <QueryClientProvider client={client}>
        <Sidebar
          storage={storage}
          installed={[plugin]}
          hostRegistryStatus="ready"
          connections={connections}
        />
      </QueryClientProvider>,
    );
  });
  await expect.poll(() => container?.textContent).toContain("Stored plugin sidebar");
  expect(skeletonElement()).toBeNull();
  expect(defaultRenders).toBe(0);
});

it("falls back to the built-in list once every host catalog settles without the selected view", async () => {
  const { storage, finishRead } = deferredStorage();
  const connections = new Map<string, HostRuntimeConnectionStatus>([
    ["host-a", "online"],
    ["host-b", "offline"],
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <Sidebar
          storage={storage}
          installed={[]}
          hostRegistryStatus="ready"
          connections={connections}
        />
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    finishRead("example/workspaces");
  });
  await expect.poll(() => client.getQueryData(["sidebar.view"])).toBe("example/workspaces");
  expect(skeletonElement()).not.toBeNull();
  expect(defaultRenders).toBe(0);

  // Settling the last reachable host's catalog notifies useHasPendingPluginCatalogs directly.
  await act(async () => {
    pluginRegistry.setCatalogStatus("host-a", "ready");
  });
  await expect.poll(() => container?.textContent).toContain("Default sidebar");
  expect(skeletonElement()).toBeNull();
  expect(defaultRenders).toBe(1);
});

it("renders the built-in list immediately with no skeleton when default is selected", async () => {
  const { storage, finishRead } = deferredStorage();
  const connections = new Map<string, HostRuntimeConnectionStatus>([["host-a", "connecting"]]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <Sidebar
          storage={storage}
          installed={[]}
          hostRegistryStatus="ready"
          connections={connections}
        />
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    finishRead("default");
  });
  await expect.poll(() => container?.textContent).toContain("Default sidebar");
  expect(skeletonElement()).toBeNull();
  expect(defaultRenders).toBe(1);
});

it("keeps the saved sidebar view selection cached for the app lifetime", async () => {
  const { storage, finishRead } = deferredStorage();
  const connections = new Map<string, HostRuntimeConnectionStatus>([["host-a", "online"]]);
  pluginRegistry.setCatalogStatus("host-a", "ready");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <Sidebar
          storage={storage}
          installed={[]}
          hostRegistryStatus="ready"
          connections={connections}
        />
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    finishRead("example/workspaces");
  });
  await expect.poll(() => client.getQueryData(["sidebar.view"])).toBe("example/workspaces");
  expect(client.getQueryCache().find({ queryKey: ["sidebar.view"] })?.gcTime).toBe(Infinity);
});
