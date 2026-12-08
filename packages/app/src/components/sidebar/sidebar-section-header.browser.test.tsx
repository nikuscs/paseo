import React from "react";
import { Text, View } from "react-native";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { SidebarSectionHeader } from "@/components/sidebar/sidebar-section-header";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";

const ACTION_NODE = (
  <View testID="section-action">
    <Text>Action</Text>
  </View>
);

describe("SidebarSectionHeader", () => {
  afterEach(() => {
    cleanup();
  });

  it("omits the collapse toggle and chevron when onToggle is not provided", async () => {
    render(
      <SidebarSectionHeader
        title="Workspaces"
        ruled={false}
        actions={ACTION_NODE}
        testID="sidebar-workspaces-section-header"
      />,
    );

    const header = document.querySelector<HTMLElement>(
      '[data-testid="sidebar-workspaces-section-header"]',
    );
    const title = document.querySelector<HTMLElement>(
      '[data-testid="sidebar-workspaces-section-header-title"]',
    );
    expect(header).not.toBeNull();
    expect(header?.getAttribute("role")).not.toBe("button");
    expect(title?.textContent).toBe("Workspaces");
    expect(title?.getAttribute("aria-hidden")).toBeNull();
    expect(document.querySelector('[data-testid="section-action"]')).not.toBeNull();

    await userEvent.hover(header!);
    expect(
      document.querySelector('[data-testid="sidebar-workspaces-section-header-chevron"]'),
    ).toBeNull();
  });

  it("renders a clickable toggle and hover chevron when onToggle is provided", async () => {
    const onToggle = vi.fn();
    render(
      <SidebarSectionHeader
        title="Pinned"
        collapsed={false}
        onToggle={onToggle}
        ruled={false}
        testID="sidebar-pinned-section-header"
      />,
    );

    const toggle = document.querySelector<HTMLElement>(
      '[data-testid="sidebar-pinned-section-header"]',
    );
    expect(toggle?.getAttribute("role")).toBe("button");

    await userEvent.hover(toggle!);
    expect(
      document.querySelector('[data-testid="sidebar-pinned-section-header-chevron"]'),
    ).not.toBeNull();

    await userEvent.click(toggle!);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("keeps collapsedWorkspaces disabled in the store", () => {
    useSidebarCollapsedSectionsStore.getState().toggleWorkspacesCollapsed();
    expect(useSidebarCollapsedSectionsStore.getState().collapsedWorkspaces).toBe(false);
  });
});
