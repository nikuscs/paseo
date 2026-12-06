import AsyncStorage from "@react-native-async-storage/async-storage";
import type { QueryClient } from "@tanstack/react-query";
import { queryClient as defaultQueryClient } from "@/data/query-client";
import {
  SIDEBAR_VIEW_QUERY_KEY,
  SIDEBAR_VIEW_STORAGE_KEY,
  type SidebarViewStorage,
} from "./selection";

/** Imperative bridge to the app's persisted sidebar view selection. */
export interface SidebarViewSelectionStore {
  /** Cached selection, or null before the persisted value has loaded. */
  getSelection(): string | null;
  /** Reads the cached selection, loading it from storage if needed. */
  readSelection(): Promise<string>;
  /** Persists a new selection and updates every mounted sidebar view observer. */
  setSelection(selection: string): Promise<void>;
  /** Notifies `listener` whenever the cached selection changes. */
  subscribe(listener: () => void): () => void;
}

export function createSidebarViewSelectionStore(
  client: QueryClient = defaultQueryClient,
  storage: SidebarViewStorage = AsyncStorage,
): SidebarViewSelectionStore {
  let pendingRead: Promise<string> | null = null;

  function readSelection(): Promise<string> {
    const cached = client.getQueryData<string>(SIDEBAR_VIEW_QUERY_KEY);
    if (typeof cached === "string") return Promise.resolve(cached);
    pendingRead ??= client
      .fetchQuery({
        queryKey: SIDEBAR_VIEW_QUERY_KEY,
        queryFn: async () => (await storage.getItem(SIDEBAR_VIEW_STORAGE_KEY)) ?? "default",
        staleTime: Infinity,
      })
      .finally(() => {
        pendingRead = null;
      });
    return pendingRead;
  }

  return {
    getSelection() {
      const cached = client.getQueryData<string>(SIDEBAR_VIEW_QUERY_KEY);
      return typeof cached === "string" ? cached : null;
    },
    readSelection,
    async setSelection(selection: string) {
      await client.cancelQueries({ queryKey: SIDEBAR_VIEW_QUERY_KEY });
      await storage.setItem(SIDEBAR_VIEW_STORAGE_KEY, selection);
      client.setQueryData(SIDEBAR_VIEW_QUERY_KEY, selection);
    },
    subscribe(listener: () => void) {
      if (client.getQueryData<string>(SIDEBAR_VIEW_QUERY_KEY) === undefined) {
        void readSelection().catch(() => {});
      }
      let last = client.getQueryData<string>(SIDEBAR_VIEW_QUERY_KEY);
      return client.getQueryCache().subscribe((event) => {
        const queryKey = event.query.queryKey;
        if (queryKey.length !== 1 || queryKey[0] !== SIDEBAR_VIEW_STORAGE_KEY) return;
        const next = client.getQueryData<string>(SIDEBAR_VIEW_QUERY_KEY);
        if (next === last) return;
        last = next;
        listener();
      });
    },
  };
}

export const sidebarViewSelectionStore = createSidebarViewSelectionStore();
