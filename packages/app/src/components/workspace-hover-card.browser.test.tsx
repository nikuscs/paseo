import React from "react";
import { Text, View } from "react-native";
import { PortalProvider } from "@gorhom/portal";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { FloatingPanelPortalHost } from "@/components/ui/floating-panel-portal";
import { WorkspaceHoverCard } from "@/components/workspace-hover-card";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";

vi.mock("@/components/sidebar-workspace-list", () => ({
  PrBadge: () => null,
}));

const WRAPPER_STYLE = { padding: 40, width: 240 } as const;
const TRIGGER_STYLE = { width: 180, height: 36 } as const;

const SAMPLE_ICON_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function makeWorkspace(overrides: Partial<SidebarWorkspaceEntry> = {}): SidebarWorkspaceEntry {
  return {
    workspaceKey: "srv-local:ws-main",
    serverId: "srv-local",
    workspaceId: "ws-main",
    projectViewKey: "srv-local:proj-acme",
    projectName: "acme-app",
    projectRootPath: "/workspace/acme-app",
    workspaceDirectory: "/workspace/acme-app",
    workspaceDirectoryLabel: "~/workspace/acme-app",
    projectKind: "git",
    workspaceKind: "local_checkout",
    name: "main",
    title: null,
    pinnedAt: null,
    labels: [],
    currentBranch: "main",
    statusBucket: "done",
    statusEnteredAt: new Date("2026-12-08T18:00:00Z"),
    waitingOn: 0,
    heartbeatCount: 0,
    createdAt: null,
    lastUserMessageAt: null,
    archivingAt: null,
    diffStat: null,
    prHint: null,
    archiveHasUncommittedChanges: null,
    archiveUnpushedCommitCount: null,
    scripts: [],
    hasRunningScripts: false,
    ...overrides,
  };
}

function renderHoverCard({
  workspace = makeWorkspace(),
  projectIconDataUri = null,
}: {
  workspace?: SidebarWorkspaceEntry;
  projectIconDataUri?: string | null;
}) {
  return render(
    <CoreRegistriesProvider>
      <PortalProvider>
        <View style={WRAPPER_STYLE}>
          <WorkspaceHoverCard
            workspace={workspace}
            prHint={workspace.prHint}
            projectIconDataUri={projectIconDataUri}
            isDragging={false}
          >
            <View testID="workspace-trigger" style={TRIGGER_STYLE}>
              <Text>{workspace.name}</Text>
            </View>
          </WorkspaceHoverCard>
        </View>
        <FloatingPanelPortalHost />
      </PortalProvider>
    </CoreRegistriesProvider>,
  );
}

describe("WorkspaceHoverCard", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the project icon and name above the workspace title when hovered", async () => {
    renderHoverCard({ projectIconDataUri: SAMPLE_ICON_DATA_URI });

    const trigger = document.querySelector<HTMLElement>('[data-testid="workspace-trigger"]');
    expect(trigger).not.toBeNull();
    await userEvent.hover(trigger!);

    await waitFor(() => {
      expect(document.querySelector('[data-testid="workspace-hover-card"]')).not.toBeNull();
    });

    const projectName = document.querySelector<HTMLElement>(
      '[data-testid="hover-card-workspace-project"]',
    );
    const projectIcon = document.querySelector<HTMLElement>(
      '[data-testid="hover-card-workspace-project-icon"]',
    );
    const workspaceName = document.querySelector<HTMLElement>(
      '[data-testid="hover-card-workspace-name"]',
    );

    expect(projectName?.textContent).toBe("acme-app");
    expect(workspaceName?.textContent).toBe("main");
    expect(projectIcon?.getAttribute("aria-hidden")).toBe("true");
    expect(projectIcon?.querySelector("img")?.getAttribute("src")).toBe(SAMPLE_ICON_DATA_URI);

    const projectRect = projectName!.getBoundingClientRect();
    const workspaceRect = workspaceName!.getBoundingClientRect();
    expect(projectRect.bottom).toBeLessThanOrEqual(workspaceRect.top);
  });

  it("falls back to the project initial badge when no custom icon data URI is provided", async () => {
    renderHoverCard({ projectIconDataUri: null });

    const trigger = document.querySelector<HTMLElement>('[data-testid="workspace-trigger"]');
    expect(trigger).not.toBeNull();
    await userEvent.hover(trigger!);

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="hover-card-workspace-project-icon"]'),
      ).not.toBeNull();
    });

    const projectIcon = document.querySelector<HTMLElement>(
      '[data-testid="hover-card-workspace-project-icon"]',
    );
    expect(projectIcon?.querySelector("img")).toBeNull();
    expect(projectIcon?.textContent).toBe("A");
  });

  it("omits the project row when the workspace has no project name", async () => {
    renderHoverCard({ workspace: makeWorkspace({ projectName: "   " }) });

    const trigger = document.querySelector<HTMLElement>('[data-testid="workspace-trigger"]');
    expect(trigger).not.toBeNull();
    await userEvent.hover(trigger!);

    await waitFor(() => {
      expect(document.querySelector('[data-testid="hover-card-workspace-name"]')).not.toBeNull();
    });

    expect(document.querySelector('[data-testid="hover-card-workspace-project"]')).toBeNull();
    expect(document.querySelector('[data-testid="hover-card-workspace-project-icon"]')).toBeNull();
  });
});
