import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PortalProvider } from "@gorhom/portal";
import { I18nextProvider } from "react-i18next";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { CoreActionsProvider } from "@/core-actions";
import { SidebarModelProvider, useSidebarListModel } from "@/components/sidebar/sidebar-model";
import { ToastProvider } from "@/contexts/toast-context";
import { defaultHostAppearance } from "@/hosts/appearance";
import { i18n } from "@/i18n/i18next";
import { getHostRuntimeStore, type HostRuntimeController } from "@/runtime/host-runtime";
import { CompactViewportContext } from "@/shell-layout/viewport-context";
import { ViewportProvider } from "@/shell-layout/viewport-provider";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";
import { useSidebarOrderStore } from "@/stores/sidebar-order-store";
import { useSidebarViewStore } from "@/stores/sidebar-view-store";
import { seedRuntimeWorkspaces } from "@/test/seed-session";
import type { HostProfile } from "@/types/host-connection";
import { WindowChromeProvider } from "@/utils/desktop-window";

let SidebarWorkspaceList: typeof import("@/components/sidebar-workspace-list").SidebarWorkspaceList;

beforeAll(async () => {
  await page.viewport(390, 844);
  ({ SidebarWorkspaceList } = await import("@/components/sidebar-workspace-list"));
});

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

const SERVER_ID = "srv-mobile-cleanup";
const PROJECT_ID = "prj-paseo";
const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

function makeHost(): HostProfile {
  const now = "2026-12-10T00:00:00.000Z";
  return {
    serverId: SERVER_ID,
    label: "Local",
    appearance: defaultHostAppearance(),
    lifecycle: {},
    connections: [],
    preferredConnectionId: null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeWorkspaces(): WorkspaceDescriptor[] {
  return [
    {
      createdAt: null,
      lastUserMessageAt: null,
      id: "ws-main",
      projectId: PROJECT_ID,
      projectDisplayName: "paseo",
      projectRootPath: "/repo/paseo",
      workspaceDirectory: "/repo/paseo",
      projectKind: "git",
      workspaceKind: "local_checkout",
      name: "main",
      status: "done",
      statusEnteredAt: null,
      archivingAt: null,
      diffStat: null,
      scripts: [],
    },
    {
      createdAt: null,
      lastUserMessageAt: null,
      id: "ws-feature",
      projectId: PROJECT_ID,
      projectDisplayName: "paseo",
      projectRootPath: "/repo/paseo",
      workspaceDirectory: "/repo/paseo/feature",
      projectKind: "git",
      workspaceKind: "worktree",
      name: "feature",
      status: "done",
      statusEnteredAt: null,
      archivingAt: null,
      diffStat: null,
      scripts: [],
    },
  ];
}

function seedSidebarSession(): void {
  const fakeClient = {
    getLastServerInfoMessage: () => null,
    isConnected: true,
    on: () => () => {},
    subscribeRawMessages: () => () => {},
    observeEvents: () => ({ subscribe: () => () => {}, release: async () => {} }),
    listLabels: async () => ({ labels: [] }),
    listProjects: async () => ({ projects: [] }),
    listWorkspaces: async () => ({ workspaces: [] }),
  } as unknown as DaemonClient;
  const runtime = getHostRuntimeStore() as unknown as {
    setHostsAndSync: (hosts: HostProfile[]) => void;
    controllers: Map<string, HostRuntimeController>;
  };
  act(() => {
    runtime.setHostsAndSync([makeHost()]);
    const controller = runtime.controllers.get(SERVER_ID) as unknown as {
      updateSnapshot: (patch: Record<string, unknown>) => void;
    };
    controller?.updateSnapshot({
      connectionStatus: "online",
      client: fakeClient,
    });
    useSessionStore.getState().initializeSession(SERVER_ID, fakeClient, 1);
    useSessionStore.getState().updateSessionServerInfo(SERVER_ID, {
      serverId: SERVER_ID,
      hostname: "localhost",
      version: "0.20.3",
      features: {
        workspaceMultiplicity: true,
        projectRemove: true,
      },
    });
    const workspaces = makeWorkspaces();
    seedRuntimeWorkspaces(SERVER_ID, new Map(workspaces.map((entry) => [entry.id, entry])));
    useSessionStore.getState().setHasHydratedWorkspaces(SERVER_ID, true);
    useSidebarOrderStore.setState({ projectOrder: [PROJECT_ID] });
    useSidebarViewStore.setState({
      groupMode: "project",
      hostFilters: [SERVER_ID],
      projectFilters: [],
    });
    useSidebarCollapsedSectionsStore.setState({
      collapsedPinned: false,
      collapsedWorkspaces: false,
      collapsedProjectKeys: new Set(),
    });
  });
}

function SidebarListHarness() {
  const model = useSidebarListModel();
  return (
    <SidebarWorkspaceList
      workspaceGroups={model.workspaceGroups}
      projectIconTargets={model.projectIconTargets}
      pinnedGroups={model.pinnedGroups}
      projects={model.projects}
      hasProjectsBeforeFilter={model.hasProjectsBeforeFilter}
      hasActiveProjectFilter={model.resolvedProjectFilters.length > 0}
      entriesStore={model.entriesStore}
      workspaceEntriesByKey={model.workspaceEntriesByKey}
      collapsedProjectKeys={model.collapsedProjectKeys}
      onToggleProjectCollapsed={model.toggleProjectCollapsed}
      shortcutIndexByWorkspaceKey={model.shortcutModel.shortcutIndexByWorkspaceKey}
      groupMode={model.groupMode}
    />
  );
}

const GESTURE_ROOT_STYLE = { flex: 1, height: "100%" as const };
const COMPACT_CONTAINER_STYLE = { width: 390, height: 700 };
const POINTER_CONTAINER_STYLE = { width: 320, height: 700 };

function SidebarChromeProviders({ compact, children }: { compact: boolean; children: ReactNode }) {
  return (
    <SafeAreaInsetsContext.Provider value={ZERO_INSETS}>
      <ViewportProvider>
        <CompactViewportContext.Provider value={compact}>
          <WindowChromeProvider>
            <PortalProvider>
              <SidebarModelProvider active keyboardNavigationActive={false}>
                {children}
              </SidebarModelProvider>
            </PortalProvider>
          </WindowChromeProvider>
        </CompactViewportContext.Provider>
      </ViewportProvider>
    </SafeAreaInsetsContext.Provider>
  );
}

function Providers({
  compact,
  queryClient,
  children,
}: {
  compact: boolean;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <GestureHandlerRootView style={GESTURE_ROOT_STYLE}>
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <CoreActionsProvider>
            <ToastProvider>
              <SidebarChromeProviders compact={compact}>{children}</SidebarChromeProviders>
            </ToastProvider>
          </CoreActionsProvider>
        </I18nextProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

interface Mounted {
  root: Root;
  container: HTMLDivElement;
}

const mounted: Mounted[] = [];

afterEach(() => {
  for (const entry of mounted.splice(0)) {
    act(() => entry.root.unmount());
    entry.container.remove();
  }
  act(() => {
    const runtime = getHostRuntimeStore() as unknown as {
      setHostsAndSync: (hosts: HostProfile[]) => void;
    };
    runtime.setHostsAndSync([]);
    useSessionStore.getState().clearSession(SERVER_ID);
    useSidebarOrderStore.setState({ projectOrder: [] });
    useSidebarViewStore.setState({ hostFilters: [], projectFilters: [], groupMode: "project" });
  });
});

async function mountSidebarList(compact: boolean): Promise<HTMLDivElement> {
  await page.viewport(compact ? 390 : 1280, compact ? 844 : 800);
  seedSidebarSession();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  container.style.width = compact ? "390px" : "320px";
  container.style.height = "700px";
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <Providers compact={compact} queryClient={queryClient}>
        <View style={compact ? COMPACT_CONTAINER_STYLE : POINTER_CONTAINER_STYLE}>
          <SidebarListHarness />
        </View>
      </Providers>,
    );
  });
  mounted.push({ root, container });
  await expect
    .poll(() => container.querySelector(`[data-testid="sidebar-project-row-${PROJECT_ID}"]`))
    .not.toBeNull();
  return container;
}

describe("mobile sidebar project row cleanup", () => {
  // The fork keeps the phone project kebab and the right-rail fold chevron, so upstream's touch
  // cleanup case (no kebab, inline chevrons) does not apply here.
  it("keeps trailing chevron and display preferences menu on desktop/pointer headers", async () => {
    const container = await mountSidebarList(false);

    expect(
      container.querySelector('[data-testid="sidebar-display-preferences-menu"]'),
    ).not.toBeNull();
    const projectRow = container.querySelector<HTMLElement>(
      `[data-testid="sidebar-project-row-${PROJECT_ID}"]`,
    )!;
    expect(projectRow.querySelector('[data-testid="sidebar-group-chevron"]')).not.toBeNull();
    expect(
      projectRow.querySelector(`[data-testid="sidebar-project-chevron-${PROJECT_ID}"]`),
    ).toBeNull();
  });
});
