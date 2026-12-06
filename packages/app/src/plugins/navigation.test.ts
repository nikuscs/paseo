import { beforeEach, describe, expect, it, vi } from "vitest";

const { push, showMobileAgent } = vi.hoisted(() => ({ push: vi.fn(), showMobileAgent: vi.fn() }));

vi.mock("expo-router", () => ({ router: { push } }));
vi.mock("@/stores/panel-store", () => ({
  usePanelStore: { getState: () => ({ showMobileAgent }) },
}));
vi.mock("@/stores/navigation-active-workspace-store", () => ({ navigateToWorkspace: vi.fn() }));
vi.mock("@/stores/workspace-layout-store", () => ({
  useWorkspaceLayoutStore: { getState: () => ({ showExplorerSidebar: vi.fn() }) },
}));

import { createPluginNavigation } from "./navigation";

describe("createPluginNavigation", () => {
  beforeEach(() => {
    push.mockClear();
    showMobileAgent.mockClear();
  });

  it("closes the mobile sidebar before opening a plugin screen, like opening a project", () => {
    const navigation = createPluginNavigation({ serverId: "srv", workspaceId: null });
    navigation.openSurface("jira", "board", undefined);
    expect(showMobileAgent).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(showMobileAgent.mock.invocationCallOrder[0]).toBeLessThan(
      push.mock.invocationCallOrder[0]!,
    );
  });

  it("closes the mobile sidebar before opening plugin settings", () => {
    const navigation = createPluginNavigation({ serverId: "srv", workspaceId: null });
    navigation.openSettings("jira", "settings");
    expect(showMobileAgent).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
  });
});
