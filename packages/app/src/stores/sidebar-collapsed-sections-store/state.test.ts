import { describe, expect, it } from "vitest";
import {
  type CollapsedProjectsState,
  collapseAllSections,
  expandAllSections,
  mergePersistedCollapsedProjects,
  serializeCollapsedProjects,
  setProjectCollapsed,
  togglePinnedCollapsed,
  toggleProjectCollapsed,
  toggleWorkspaceGroupCollapsed,
} from "@/stores/sidebar-collapsed-sections-store/state";

function emptyState(): CollapsedProjectsState {
  return {
    collapsedProjectKeys: new Set(),
    collapsedWorkspaceGroupKeys: new Set(),
    collapsedPinned: false,
  };
}

describe("sidebar collapsed projects transitions", () => {
  it("tracks collapsed project keys as a Set", () => {
    let state = emptyState();

    state = setProjectCollapsed(state, "project-a", true);
    state = toggleProjectCollapsed(state, "project-b");
    state = toggleProjectCollapsed(state, "project-a");
    state = toggleWorkspaceGroupCollapsed(state, "running");

    expect(Array.from(state.collapsedProjectKeys)).toEqual(["project-b"]);
    expect(Array.from(state.collapsedWorkspaceGroupKeys)).toEqual(["running"]);
  });

  it("collapses every listed section and Pinned, keeping what was already collapsed", () => {
    const state = collapseAllSections(setProjectCollapsed(emptyState(), "project-a", true), {
      projectKeys: ["project-b", "project-c"],
      workspaceGroupKeys: ["running", "done"],
    });

    expect(Array.from(state.collapsedProjectKeys)).toEqual(["project-a", "project-b", "project-c"]);
    expect(Array.from(state.collapsedWorkspaceGroupKeys)).toEqual(["running", "done"]);
    expect(state.collapsedPinned).toBe(true);
  });

  it("expands every section and Pinned", () => {
    const collapsed = collapseAllSections(emptyState(), {
      projectKeys: ["project-a"],
      workspaceGroupKeys: ["running"],
    });

    expect(serializeCollapsedProjects(expandAllSections(collapsed))).toEqual({
      collapsedProjectKeys: [],
      collapsedWorkspaceGroupKeys: [],
      collapsedPinned: false,
    });
  });

  it("folds and opens groups that start folded through the inverse of their key", () => {
    const opened = toggleWorkspaceGroupCollapsed(emptyState(), "inbox:settled");
    const collapsed = collapseAllSections(opened, {
      projectKeys: [],
      workspaceGroupKeys: ["inbox:done"],
      collapsedByDefaultGroupKeys: ["inbox:settled"],
    });
    expect(Array.from(collapsed.collapsedWorkspaceGroupKeys)).toEqual(["inbox:done"]);

    const expanded = expandAllSections(collapsed, ["inbox:settled"]);
    expect(Array.from(expanded.collapsedWorkspaceGroupKeys)).toEqual(["inbox:settled"]);
  });

  it("serializes collapsed project keys for preference storage", () => {
    const state: CollapsedProjectsState = {
      collapsedProjectKeys: new Set(["project-a", "project-b"]),
      collapsedWorkspaceGroupKeys: new Set(["running"]),
      collapsedPinned: true,
    };

    expect(serializeCollapsedProjects(state)).toEqual({
      collapsedProjectKeys: ["project-a", "project-b"],
      collapsedWorkspaceGroupKeys: ["running"],
      collapsedPinned: true,
    });
  });

  it("toggles and restores the pinned section collapse flag", () => {
    const toggled = togglePinnedCollapsed(emptyState());
    expect(toggled.collapsedPinned).toBe(true);

    const restored = mergePersistedCollapsedProjects({ collapsedPinned: true }, emptyState());
    expect(restored.collapsedPinned).toBe(true);
  });

  it("rejects the complete value when a persisted project key is invalid", () => {
    const restored = mergePersistedCollapsedProjects(
      { collapsedProjectKeys: ["project-a", "project-b", 42] },
      emptyState(),
    );

    expect(Array.from(restored.collapsedProjectKeys)).toEqual([]);
    expect(Array.from(restored.collapsedWorkspaceGroupKeys)).toEqual([]);
  });

  it("keeps the existing state object when persisted preferences do not change collapsed keys", () => {
    const currentState = emptyState();

    expect(mergePersistedCollapsedProjects(undefined, currentState)).toBe(currentState);
    expect(mergePersistedCollapsedProjects({}, currentState)).toBe(currentState);
    expect(mergePersistedCollapsedProjects({ collapsedProjectKeys: [] }, currentState)).toBe(
      currentState,
    );
  });
});
