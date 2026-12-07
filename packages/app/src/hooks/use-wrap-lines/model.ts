import type { ChangesPreferences } from "@/hooks/use-changes-preferences/storage";
import type { AppSettings } from "@/hooks/use-settings/storage";

/** What a surface shows: its own choice when it made one, otherwise the global setting. */
export function resolveWrapLines(input: { global: boolean; override: boolean | null }): boolean {
  return input.override ?? input.global;
}

/**
 * Sets the global Wrap lines setting and clears every surface's own choice, so the global setting
 * applies everywhere until a surface toggles again.
 */
export async function saveGlobalWrapLines(input: {
  wrapLines: boolean;
  updateSettings(updates: Partial<AppSettings>): Promise<void>;
  updateChangesPreferences(updates: Partial<ChangesPreferences>): Promise<void>;
}): Promise<void> {
  await Promise.all([
    input.updateSettings({ wrapLines: input.wrapLines, fileWrapLinesOverride: null }),
    input.updateChangesPreferences({ wrapLinesOverride: null }),
  ]);
}
