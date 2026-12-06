import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createSidebarViewSelectionStore } from "./controller";
import { SIDEBAR_VIEW_QUERY_KEY, type SidebarViewStorage } from "./selection";

function memoryStorage(initial: string | null = null): {
  storage: SidebarViewStorage;
  value: () => string | null;
} {
  let current = initial;
  return {
    storage: {
      async getItem() {
        return current;
      },
      async setItem(_key, value) {
        current = value;
      },
    },
    value: () => current,
  };
}

describe("createSidebarViewSelectionStore", () => {
  it("loads the persisted selection when subscribed before any component mounts", async () => {
    const queryClient = new QueryClient();
    const { storage } = memoryStorage("focus-sidebar/focus");
    const store = createSidebarViewSelectionStore(queryClient, storage);
    const onChange = vi.fn();

    expect(store.getSelection()).toBeNull();
    const unsubscribe = store.subscribe(onChange);

    await vi.waitFor(() => {
      expect(store.getSelection()).toBe("focus-sidebar/focus");
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("persists changes, updates the query cache, and notifies subscribers", async () => {
    const queryClient = new QueryClient();
    const { storage, value } = memoryStorage("default");
    const store = createSidebarViewSelectionStore(queryClient, storage);
    expect(await store.readSelection()).toBe("default");

    const changes: (string | null)[] = [];
    const unsubscribe = store.subscribe(() => {
      changes.push(store.getSelection());
    });

    await store.setSelection("focus-sidebar/focus");
    expect(value()).toBe("focus-sidebar/focus");
    expect(queryClient.getQueryData(SIDEBAR_VIEW_QUERY_KEY)).toBe("focus-sidebar/focus");
    expect(changes).toEqual(["focus-sidebar/focus"]);

    // Mirrors a change initiated from Settings > Sidebar.
    queryClient.setQueryData(SIDEBAR_VIEW_QUERY_KEY, "default");
    expect(changes).toEqual(["focus-sidebar/focus", "default"]);

    // Identical updates do not double-notify.
    queryClient.setQueryData(SIDEBAR_VIEW_QUERY_KEY, "default");
    expect(changes).toEqual(["focus-sidebar/focus", "default"]);

    unsubscribe();
    await store.setSelection("focus-sidebar/focus");
    expect(changes).toEqual(["focus-sidebar/focus", "default"]);
  });
});
