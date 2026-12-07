import type { QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { readValidatedJson, readValidatedString } from "@/storage/validated-storage";

export const CHANGES_PREFERENCES_STORAGE_KEY = "@paseo:changes-preferences";
export const LEGACY_WRAP_LINES_STORAGE_KEY = "diff-wrap-lines";
export const CHANGES_PREFERENCES_QUERY_KEY = ["changes-preferences"];

const changesPreferencesSchema = z.strictObject({
  layout: z.enum(["unified", "split"]).optional(),
  desktopTreeVisible: z.boolean().optional(),
  // Read the former overloaded preference once so existing installations keep their desktop tree.
  viewMode: z.enum(["flat", "tree"]).optional(),
  // COMPAT(changesWrapLines): the tab's own value before the global Wrap lines setting; read as the
  // override, remove after 2027-06-07.
  wrapLines: z.boolean().optional(),
  wrapLinesOverride: z.boolean().nullable().optional(),
  hideWhitespace: z.boolean().optional(),
  inlineDiff: z.boolean().optional(),
  commitsCollapsed: z.boolean().optional(),
  hideTestFiles: z.boolean().optional(),
});

export interface ChangesPreferences {
  layout: "unified" | "split";
  desktopTreeVisible: boolean;
  /** The tab's own Wrap lines choice; null follows the global Wrap lines setting. */
  wrapLinesOverride: boolean | null;
  hideWhitespace: boolean;
  inlineDiff: boolean;
  commitsCollapsed: boolean;
  hideTestFiles: boolean;
}

export const DEFAULT_CHANGES_PREFERENCES: ChangesPreferences = {
  layout: "unified",
  desktopTreeVisible: false,
  wrapLinesOverride: null,
  hideWhitespace: false,
  inlineDiff: false,
  commitsCollapsed: true,
  hideTestFiles: false,
};

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

async function loadLegacyWrapLinesPreference(storage: KeyValueStorage): Promise<boolean | null> {
  const legacyValue = await readValidatedString(
    storage,
    LEGACY_WRAP_LINES_STORAGE_KEY,
    z.enum(["true", "false"]),
  );
  return legacyValue === null ? null : legacyValue === "true";
}

/**
 * Wrapping was off by default before the global setting, so a stored off can't be told apart from
 * never choosing. Legacy values follow the global setting, which wraps by default; an enabled tab
 * stays enabled.
 */
function legacyWrapLinesOverride(wrapLines: boolean | null): boolean | null {
  return wrapLines === true ? true : null;
}

export async function loadChangesPreferencesFromStorage(
  storage: KeyValueStorage,
): Promise<ChangesPreferences> {
  const stored = await readValidatedJson(
    storage,
    CHANGES_PREFERENCES_STORAGE_KEY,
    changesPreferencesSchema,
  );
  if (stored) {
    const { viewMode, wrapLines, ...currentPreferences } = stored;
    return {
      ...DEFAULT_CHANGES_PREFERENCES,
      ...currentPreferences,
      desktopTreeVisible: stored.desktopTreeVisible ?? viewMode === "tree",
      wrapLinesOverride:
        stored.wrapLinesOverride === undefined
          ? legacyWrapLinesOverride(wrapLines ?? null)
          : stored.wrapLinesOverride,
    };
  }

  const legacyWrapLines = await loadLegacyWrapLinesPreference(storage);
  const next = {
    ...DEFAULT_CHANGES_PREFERENCES,
    wrapLinesOverride: legacyWrapLinesOverride(legacyWrapLines),
  } satisfies ChangesPreferences;
  await storage.setItem(CHANGES_PREFERENCES_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function saveChangesPreferences(input: {
  queryClient: QueryClient;
  updates: Partial<ChangesPreferences>;
  storage: KeyValueStorage;
}): Promise<void> {
  const prev =
    input.queryClient.getQueryData<ChangesPreferences>(CHANGES_PREFERENCES_QUERY_KEY) ??
    DEFAULT_CHANGES_PREFERENCES;
  const next = { ...prev, ...input.updates };
  input.queryClient.setQueryData<ChangesPreferences>(CHANGES_PREFERENCES_QUERY_KEY, next);
  await input.storage.setItem(CHANGES_PREFERENCES_STORAGE_KEY, JSON.stringify(next));
}
