import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { useFetchQuery } from "@/data/query";
import { useCallback } from "react";
import type { PluginCatalogStatus } from "../registry";
import type { PluginThemeContribution } from "../types";
import { parsePluginThemeContribution, type PluginThemeOption } from "./index";

/**
 * The last plugin theme the app painted, kept on the device. A plugin theme only exists once its
 * host's catalog has loaded, so without this the app boots in the default theme and repaints when
 * the host answers.
 */
export interface SavedPluginTheme {
  id: string;
  serverId: string;
  contribution: PluginThemeContribution;
}

const SAVED_PLUGIN_THEME_KEY = "@paseo:saved-plugin-theme";
const SAVED_PLUGIN_THEME_QUERY_KEY = ["saved-plugin-theme"];

function parseSavedPluginTheme(raw: string | null): SavedPluginTheme | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { id, serverId, contribution } = value as Record<string, unknown>;
    if (typeof id !== "string" || typeof serverId !== "string") return null;
    return { id, serverId, contribution: parsePluginThemeContribution(contribution) };
  } catch {
    return null;
  }
}

export function savedPluginThemeFor(option: PluginThemeOption): SavedPluginTheme {
  // The resolved name, so the saved copy needs no plugin translations.
  return {
    id: option.id,
    serverId: option.serverId,
    contribution: { ...option.contribution, name: option.name },
  };
}

/**
 * The saved theme stands in for the selected one until the host that contributed it has loaded
 * its catalog. Once it has, the catalog decides, so a removed or disabled theme falls back.
 */
export function savedThemeStandIn(input: {
  pluginThemeId: string | null;
  saved: SavedPluginTheme | null;
  catalogStatus: PluginCatalogStatus;
}): SavedPluginTheme | null {
  const { pluginThemeId, saved, catalogStatus } = input;
  if (!saved || saved.id !== pluginThemeId) return null;
  return catalogStatus === "ready" ? null : saved;
}

export function useSavedPluginTheme(): {
  saved: SavedPluginTheme | null;
  isLoading: boolean;
  save: (option: PluginThemeOption) => void;
} {
  const queryClient = useQueryClient();
  const { data, isPending } = useFetchQuery({
    queryKey: SAVED_PLUGIN_THEME_QUERY_KEY,
    queryFn: async () => parseSavedPluginTheme(await AsyncStorage.getItem(SAVED_PLUGIN_THEME_KEY)),
    dataShape: "value",
    // This device writes the only copy, through the query cache.
    immutableWhen: () => true,
  });
  const save = useCallback(
    (option: PluginThemeOption) => {
      const next = savedPluginThemeFor(option);
      const serialized = JSON.stringify(next);
      const current = queryClient.getQueryData<SavedPluginTheme | null>(
        SAVED_PLUGIN_THEME_QUERY_KEY,
      );
      if (current && JSON.stringify(current) === serialized) return;
      queryClient.setQueryData(SAVED_PLUGIN_THEME_QUERY_KEY, next);
      void AsyncStorage.setItem(SAVED_PLUGIN_THEME_KEY, serialized).catch((error) =>
        console.warn("[Themes] Failed to save the plugin theme", error),
      );
    },
    [queryClient],
  );
  return { saved: data ?? null, isLoading: isPending, save };
}
