import { useCallback } from "react";
import { useChangesPreferences } from "@/hooks/use-changes-preferences";
import { useAppSettings } from "@/hooks/use-settings";
import { resolveWrapLines, saveGlobalWrapLines } from "./model";

export interface SurfaceWrapLines {
  wrapLines: boolean;
  /** Sets the surface's own choice to the opposite of what it shows. */
  toggleWrapLines(): void;
}

/** The global Wrap lines setting. Changing it clears the Changes tab's and file viewer's choices. */
export function useGlobalWrapLines(): {
  wrapLines: boolean;
  setWrapLines(wrapLines: boolean): void;
} {
  const { settings, updateSettings } = useAppSettings();
  const { updatePreferences } = useChangesPreferences();
  const setWrapLines = useCallback(
    (wrapLines: boolean) =>
      void saveGlobalWrapLines({
        wrapLines,
        updateSettings,
        updateChangesPreferences: updatePreferences,
      }),
    [updatePreferences, updateSettings],
  );
  return { wrapLines: settings.wrapLines, setWrapLines };
}

/** Wrap lines in the Changes tab's diff. */
export function useChangesWrapLines(): SurfaceWrapLines {
  const { settings } = useAppSettings();
  const { preferences, updatePreferences } = useChangesPreferences();
  const wrapLines = resolveWrapLines({
    global: settings.wrapLines,
    override: preferences.wrapLinesOverride,
  });
  const toggleWrapLines = useCallback(
    () => void updatePreferences({ wrapLinesOverride: !wrapLines }),
    [updatePreferences, wrapLines],
  );
  return { wrapLines, toggleWrapLines };
}

/** Wrap lines in the file viewer's source view. */
export function useFileWrapLines(): SurfaceWrapLines {
  const { settings, updateSettings } = useAppSettings();
  const wrapLines = resolveWrapLines({
    global: settings.wrapLines,
    override: settings.fileWrapLinesOverride,
  });
  const toggleWrapLines = useCallback(
    () => void updateSettings({ fileWrapLinesOverride: !wrapLines }),
    [updateSettings, wrapLines],
  );
  return { wrapLines, toggleWrapLines };
}
