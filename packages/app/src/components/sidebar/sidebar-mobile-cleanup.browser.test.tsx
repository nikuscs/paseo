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

function makeHost(serverId: string, label: string): HostProfile {
  const now = "2026-12-10T00:00:00.000Z";
  return {
    serverId,
    label,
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

function makeUnownedWorkspace(id: string, name: string): WorkspaceDescriptor {
  return {
    createdAt: null,
    lastUserMessageAt: null,
    id,
    projectId: null,
    projectDisplayName: null,
    projectRootPath: null,
    workspaceDirectory: `/managed/${id}`,
    projectKind: null,
    workspaceKind: "local_checkout",
    name,
    status: "done",
    statusEnteredAt: null,
    archivingAt: null,
    diffStat: null,
    scripts: [],
  };
}

interface SidebarHostFixture {
  serverId: string;
  label: string;
  workspaces: WorkspaceDescriptor[];
  supportsNoProject?: boolean;
}

const DEFAULT_HOSTS: SidebarHostFixture[] = [
  { serverId: SERVER_ID, label: "Local", workspaces: makeWorkspaces() },
];

let seededServerIds: string[] = [];

function seedSidebarSession(hosts: SidebarHostFixture[] = DEFAULT_HOSTS): void {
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
  seededServerIds = hosts.map((host) => host.serverId);
  act(() => {
    runtime.setHostsAndSync(hosts.map((host) => makeHost(host.serverId, host.label)));
    for (const host of hosts) {
      const controller = runtime.controllers.get(host.serverId) as unknown as {
        updateSnapshot: (patch: Record<string, unknown>) => void;
      };
      controller?.updateSnapshot({
        connectionStatus: "online",
        client: fakeClient,
      });
      useSessionStore.getState().initializeSession(host.serverId, fakeClient, 1);
      useSessionStore.getState().updateSessionServerInfo(host.serverId, {
        serverId: host.serverId,
        hostname: "localhost",
        version: "0.20.3",
        features: {
          workspaceMultiplicity: true,
          projectRemove: true,
          ...(host.supportsNoProject ? { projectlessWorkspaces: true } : {}),
        },
      });
      seedRuntimeWorkspaces(
        host.serverId,
        new Map(host.workspaces.map((entry) => [entry.id, entry])),
      );
      useSessionStore.getState().setHasHydratedWorkspaces(host.serverId, true);
    }
    useSidebarOrderStore.setState({ projectOrder: [PROJECT_ID] });
    useSidebarViewStore.setState({
      groupMode: "project",
      hostFilters: seededServerIds,
      projectFilters: [],
    });
    useSidebarCollapsedSectionsStore.setState({
      collapsedPinned: false,
      collapsedWorkspaces: false,
      collapsedProjectKeys: new Set(),
      collapsedWorkspaceGroupKeys: new Set(),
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
      unownedWorkspaces={model.unownedWorkspaces}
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
    for (const serverId of seededServerIds) useSessionStore.getState().clearSession(serverId);
    useSidebarOrderStore.setState({ projectOrder: [] });
    useSidebarViewStore.setState({ hostFilters: [], projectFilters: [], groupMode: "project" });
  });
});

async function mountSidebarList(
  compact: boolean,
  hosts: SidebarHostFixture[] = DEFAULT_HOSTS,
  readyTestId = `sidebar-project-row-${PROJECT_ID}`,
): Promise<HTMLDivElement> {
  await page.viewport(compact ? 390 : 1280, compact ? 844 : 800);
  seedSidebarSession(hosts);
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
  await expect.poll(() => container.querySelector(`[data-testid="${readyTestId}"]`)).not.toBeNull();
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

const DEVBOX_ID = "srv-devbox";

function hostsWithScratchWorkspaces(): SidebarHostFixture[] {
  return [
    {
      serverId: SERVER_ID,
      label: "Laptop",
      workspaces: [...makeWorkspaces(), makeUnownedWorkspace("scratch-a", "Scratch A")],
    },
    {
      serverId: DEVBOX_ID,
      label: "Devbox",
      workspaces: [makeUnownedWorkspace("scratch-b", "Scratch B")],
    },
  ];
}

function byTestId(container: HTMLElement, testId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

function noProjectRows(container: HTMLElement): string[] {
  const group = byTestId(container, "sidebar-no-project-group");
  if (!group) return [];
  return [...group.querySelectorAll<HTMLElement>('[data-testid^="sidebar-workspace-row-"]')].map(
    (row) => row.dataset.testid ?? "",
  );
}

describe("No project group", () => {
  it("holds the workspaces with no project from every host, with their host, above the projects", async () => {
    const container = await mountSidebarList(
      false,
      hostsWithScratchWorkspaces(),
      "sidebar-no-project-group",
    );

    const group = byTestId(container, "sidebar-no-project-group")!;
    const header = byTestId(container, "sidebar-no-project-group-header")!;
    expect(header.textContent).toBe("No project");
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(noProjectRows(container).sort()).toEqual([
      `sidebar-workspace-row-${DEVBOX_ID}:scratch-b`,
      `sidebar-workspace-row-${SERVER_ID}:scratch-a`,
    ]);
    expect(group.textContent).toContain("Laptop");
    expect(group.textContent).toContain("Devbox");
    // Not a project: no menu. No host here can start a workspace with no project, so no '+'.
    expect(group.querySelector('[data-testid^="sidebar-project-new-worktree-"]')).toBeNull();
    expect(byTestId(container, "sidebar-no-project-new-workspace")).toBeNull();
    expect(group.querySelector('[data-testid^="sidebar-project-kebab-"]')).toBeNull();

    const projectRow = byTestId(container, `sidebar-project-row-${PROJECT_ID}`)!;
    expect(group.contains(projectRow)).toBe(false);
    expect(group.compareDocumentPosition(projectRow) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );
  });

  it("offers a new workspace with no project when a host in the group can start one", async () => {
    const [laptop, devbox] = hostsWithScratchWorkspaces();
    const container = await mountSidebarList(
      true,
      [laptop!, { ...devbox!, supportsNoProject: true }],
      "sidebar-no-project-new-workspace",
    );

    const button = byTestId(container, "sidebar-no-project-new-workspace")!;
    expect(button.getAttribute("aria-label")).toBe("Create a new workspace with no project");
    expect(byTestId(container, "sidebar-no-project-group")!.contains(button)).toBe(true);
  });

  it("folds under its own collapse key", async () => {
    const container = await mountSidebarList(
      false,
      hostsWithScratchWorkspaces(),
      "sidebar-no-project-group",
    );

    act(() => byTestId(container, "sidebar-no-project-group-header")!.click());

    await expect
      .poll(() =>
        byTestId(container, "sidebar-no-project-group-header")?.getAttribute("aria-expanded"),
      )
      .toBe("false");
    expect(noProjectRows(container)).toEqual([]);
    expect(
      useSidebarCollapsedSectionsStore.getState().collapsedWorkspaceGroupKeys.has("no-project"),
    ).toBe(true);
    // The project keeps its rows.
    expect(byTestId(container, `sidebar-workspace-row-${SERVER_ID}:ws-main`)).not.toBeNull();
  });

  it("replaces the empty state when the hosts have no project", async () => {
    const container = await mountSidebarList(
      false,
      [
        {
          serverId: SERVER_ID,
          label: "Laptop",
          workspaces: [makeUnownedWorkspace("scratch-a", "Scratch A")],
        },
      ],
      "sidebar-no-project-group",
    );

    expect(noProjectRows(container)).toEqual([`sidebar-workspace-row-${SERVER_ID}:scratch-a`]);
    expect(byTestId(container, "sidebar-project-empty-state")).toBeNull();
  });

  it("shows the empty state when there is no project and no workspace", async () => {
    const container = await mountSidebarList(
      false,
      [{ serverId: SERVER_ID, label: "Laptop", workspaces: [] }],
      "sidebar-project-empty-state",
    );

    expect(byTestId(container, "sidebar-no-project-group")).toBeNull();
  });

  // One mount: a fresh mount after the view store changed under a mounted sidebar renders nothing
  // in this harness, whatever the workspaces.
  it("hides under a project filter and lists them as plain rows when grouped by status or by nothing", async () => {
    const container = await mountSidebarList(
      false,
      hostsWithScratchWorkspaces(),
      "sidebar-no-project-group",
    );

    act(() => useSidebarViewStore.setState({ projectFilters: [PROJECT_ID] }));
    await expect.poll(() => byTestId(container, "sidebar-no-project-group")).toBeNull();
    expect(byTestId(container, `sidebar-workspace-row-${SERVER_ID}:scratch-a`)).toBeNull();
    expect(byTestId(container, `sidebar-workspace-row-${SERVER_ID}:ws-main`)).not.toBeNull();
    act(() => useSidebarViewStore.setState({ projectFilters: [] }));
    await expect.poll(() => byTestId(container, "sidebar-no-project-group")).not.toBeNull();

    for (const groupMode of ["status", "none"] as const) {
      act(() => useSidebarViewStore.setState({ groupMode }));

      await expect.poll(() => byTestId(container, "sidebar-no-project-group")).toBeNull();
      expect(byTestId(container, `sidebar-workspace-row-${SERVER_ID}:scratch-a`)).not.toBeNull();
      expect(byTestId(container, `sidebar-workspace-row-${DEVBOX_ID}:scratch-b`)).not.toBeNull();
      expect(container.textContent).not.toContain("No project");
    }
  });
});
