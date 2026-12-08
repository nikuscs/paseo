import { PluginTranslationRuntime } from "@getpaseo/plugin/client/host";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { HostRegistryStatus, HostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import type { PluginCatalogStatus } from "../registry";
import { hasPendingPluginCatalogs } from "../surface-contribution";
import type { InstalledPlugin } from "../types";
import { resolveSidebarView } from "./catalog";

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

function catalogStatuses(
  statuses: Record<string, PluginCatalogStatus>,
): (serverId: string) => PluginCatalogStatus {
  return (serverId) => statuses[serverId] ?? "loading";
}

function connections(
  entries: Record<string, HostRuntimeConnectionStatus>,
): ReadonlyMap<string, HostRuntimeConnectionStatus> {
  return new Map(Object.entries(entries));
}

describe("hasPendingPluginCatalogs", () => {
  it("is true while the host registry itself is still loading", () => {
    const status: HostRegistryStatus = "loading";
    expect(
      hasPendingPluginCatalogs({
        hostRegistryStatus: status,
        connections: connections({}),
        getCatalogStatus: catalogStatuses({}),
      }),
    ).toBe(true);
  });

  it("is false when the host registry is ready and no hosts are configured", () => {
    expect(
      hasPendingPluginCatalogs({
        hostRegistryStatus: "ready",
        connections: connections({}),
        getCatalogStatus: catalogStatuses({}),
      }),
    ).toBe(false);
  });

  it.each([
    ["idle", "loading", true],
    ["connecting", "loading", true],
    ["connecting", "ready", true],
    ["online", "loading", true],
    ["online", "ready", false],
    ["online", "error", false],
    ["offline", "loading", false],
    ["error", "loading", false],
  ] as const)(
    "treats %s host with %s catalog as pending=%s",
    (connectionStatus, catalogStatus, expected) => {
      expect(
        hasPendingPluginCatalogs({
          hostRegistryStatus: "ready",
          connections: connections({ "host-a": connectionStatus }),
          getCatalogStatus: catalogStatuses({ "host-a": catalogStatus }),
        }),
      ).toBe(expected);
    },
  );

  it("stays pending until every reachable host has settled", () => {
    expect(
      hasPendingPluginCatalogs({
        hostRegistryStatus: "ready",
        connections: connections({ "host-a": "online", "host-b": "connecting" }),
        getCatalogStatus: catalogStatuses({ "host-a": "ready", "host-b": "loading" }),
      }),
    ).toBe(true);

    expect(
      hasPendingPluginCatalogs({
        hostRegistryStatus: "ready",
        connections: connections({
          "host-a": "online",
          "host-b": "offline",
          "host-c": "online",
          "host-d": "error",
        }),
        getCatalogStatus: catalogStatuses({
          "host-a": "ready",
          "host-b": "loading",
          "host-c": "error",
          "host-d": "loading",
        }),
      }),
    ).toBe(false);
  });
});

describe("resolveSidebarView", () => {
  it("shows loading while a selected plugin view is missing and catalogs are still pending", () => {
    const resolved = resolveSidebarView({
      selection: { status: "ready", selection: "example/workspaces" },
      installed: [],
      catalogsPending: true,
    });

    expect(resolved).toEqual({ status: "loading" });
  });

  it("shows the selected plugin view once loaded, even if another host catalog is still pending", () => {
    const plugin = installedWithView("host-a", "example", "workspaces");
    const resolved = resolveSidebarView({
      selection: { status: "ready", selection: "example/workspaces" },
      installed: [plugin],
      catalogsPending: true,
    });

    expect(resolved.status).toBe("plugin");
    if (resolved.status === "plugin") {
      expect(resolved.entry.id).toBe("example/workspaces");
      expect(resolved.entry.plugin).toBe(plugin);
    }
  });

  it("falls back to default when the selected plugin view is missing and every catalog settled", () => {
    const resolved = resolveSidebarView({
      selection: { status: "ready", selection: "example/workspaces" },
      installed: [],
      catalogsPending: false,
    });

    expect(resolved).toEqual({ status: "default" });
  });

  it("shows default immediately without waiting on catalogs when default is selected", () => {
    const resolved = resolveSidebarView({
      selection: { status: "ready", selection: "default" },
      installed: [],
      catalogsPending: true,
    });

    expect(resolved).toEqual({ status: "default" });
  });

  it("preserves loading and error states from the selection read", () => {
    expect(
      resolveSidebarView({
        selection: { status: "loading" },
        installed: [],
        catalogsPending: false,
      }),
    ).toEqual({ status: "loading" });
    expect(
      resolveSidebarView({
        selection: { status: "error", error: new Error("storage failed") },
        installed: [],
        catalogsPending: true,
      }),
    ).toEqual({ status: "error" });
  });
});
