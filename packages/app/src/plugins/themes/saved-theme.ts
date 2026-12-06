import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { z } from "zod";
import { useFetchQuery } from "@/data/query";
import type { Theme } from "@/styles/theme";
import { usePluginCatalogStatus, type PluginCatalogStatus } from "../registry";
import { buildPluginTheme, pluginThemeContributionSchema, type PluginThemeOption } from "./index";

/**
 * The last plugin theme the app painted, kept on the device. A plugin theme only exists once its
 * host's catalog has loaded, so without this the app boots in the default theme and repaints when
 * the host answers.
 */
const savedPluginThemeSchema = z.object({
  id: z.string(),
  serverId: z.string(),
  contribution: pluginThemeContributionSchema,
});
export type SavedPluginTheme = z.infer<typeof savedPluginThemeSchema>;

const SAVED_PLUGIN_THEME_KEY = "@paseo:saved-plugin-theme";
const SAVED_PLUGIN_THEME_QUERY_KEY = ["saved-plugin-theme"];

/** A missing, corrupt or outdated saved theme is no saved theme. */
export function parseSavedPluginTheme(raw: string | null): SavedPluginTheme | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  return savedPluginThemeSchema.safeParse(value).data ?? null;
}

export function savedPluginThemeFor(option: PluginThemeOption): SavedPluginTheme {
  // The resolved name, so the saved copy needs no plugin translations.
  return {
    id: option.id,
    serverId: option.serverId,
    contribution: { ...option.contribution, name: option.name },
  };
}

export interface SavedThemeStandInInput {
  pluginThemeId: string | null;
  saved: SavedPluginTheme | null;
  catalogStatus: PluginCatalogStatus;
}

/**
 * The saved theme stands in for the selected one until the host that contributed it has loaded
 * its catalog. Once it has, the catalog decides, so a removed or disabled theme falls back.
 */
export function savedThemeStandIn(input: SavedThemeStandInInput): SavedPluginTheme | null {
  const { pluginThemeId, saved, catalogStatus } = input;
  if (!saved || saved.id !== pluginThemeId) return null;
  return catalogStatus === "ready" ? null : saved;
}

export type SavedThemeStandInState =
  | { status: "loading" }
  | { status: "ready"; theme: Theme | null };

export interface SavedThemeStandIn {
  state: SavedThemeStandInState;
  /** Saves the theme the catalog resolved, for the next boot. */
  save: (option: PluginThemeOption) => void;
}

/** The theme to paint for `pluginThemeId` while its host's catalog has not loaded. */
export function useSavedThemeStandIn(pluginThemeId: string | null): SavedThemeStandIn {
  const queryClient = useQueryClient();
  const query = useFetchQuery({
    queryKey: SAVED_PLUGIN_THEME_QUERY_KEY,
    queryFn: async () => parseSavedPluginTheme(await AsyncStorage.getItem(SAVED_PLUGIN_THEME_KEY)),
    dataShape: "value",
    // This device writes the only copy, through the query cache.
    immutableWhen: () => true,
  });
  const saved = query.data ?? null;
  // With nothing saved the status is not read, so any host id will do.
  const catalogStatus = usePluginCatalogStatus(saved?.serverId ?? "");
  const standIn = savedThemeStandIn({ pluginThemeId, saved, catalogStatus });
  const theme = useMemo(() => standIn && buildPluginTheme(standIn.contribution), [standIn]);

  const save = useCallback(
    (option: PluginThemeOption) => {
      const next = savedPluginThemeFor(option);
      const serialized = JSON.stringify(next);
      const current = queryClient.getQueryData(SAVED_PLUGIN_THEME_QUERY_KEY);
      if (JSON.stringify(current) === serialized) return;
      queryClient.setQueryData(SAVED_PLUGIN_THEME_QUERY_KEY, next);
      void AsyncStorage.setItem(SAVED_PLUGIN_THEME_KEY, serialized).catch((error) =>
        console.warn("[Themes] Failed to save the plugin theme", error),
      );
    },
    [queryClient],
  );

  let state: SavedThemeStandInState = { status: "loading" };
  if (!query.isPending) state = { status: "ready", theme };
  return { state, save };
}
