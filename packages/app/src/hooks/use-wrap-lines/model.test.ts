import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { createInMemoryKeyValueStorage as createChangesStorage } from "@/hooks/use-changes-preferences/fakes";
import {
  CHANGES_PREFERENCES_QUERY_KEY,
  DEFAULT_CHANGES_PREFERENCES,
  loadChangesPreferencesFromStorage,
  saveChangesPreferences,
} from "@/hooks/use-changes-preferences/storage";
import {
  createFakeDesktopBridge,
  createInMemoryKeyValueStorage as createSettingsStorage,
} from "@/hooks/use-settings/fakes";
import { loadAppSettingsFromStorage, saveAppSettings } from "@/hooks/use-settings/storage";
import { resolveWrapLines, saveGlobalWrapLines } from "./model";

describe("resolveWrapLines", () => {
  it("follows the global setting while the surface has no choice of its own", () => {
    expect(resolveWrapLines({ global: true, override: null })).toBe(true);
    expect(resolveWrapLines({ global: false, override: null })).toBe(false);
  });

  it("shows the surface's own choice over the global setting", () => {
    expect(resolveWrapLines({ global: true, override: false })).toBe(false);
    expect(resolveWrapLines({ global: false, override: true })).toBe(true);
  });
});

describe("saveGlobalWrapLines", () => {
  function setup() {
    const queryClient = new QueryClient();
    const settingsDeps = { storage: createSettingsStorage(), desktop: createFakeDesktopBridge() };
    const changesStorage = createChangesStorage();
    queryClient.setQueryData(CHANGES_PREFERENCES_QUERY_KEY, DEFAULT_CHANGES_PREFERENCES);
    return {
      queryClient,
      settingsDeps,
      changesStorage,
      updateSettings: (updates: Parameters<typeof saveAppSettings>[0]["updates"]) =>
        saveAppSettings({ queryClient, updates, deps: settingsDeps }),
      updateChangesPreferences: (
        updates: Parameters<typeof saveChangesPreferences>[0]["updates"],
      ) => saveChangesPreferences({ queryClient, updates, storage: changesStorage }),
    };
  }

  it("clears the Changes tab's and file viewer's choices so the global setting applies", async () => {
    const env = setup();
    await env.updateSettings({ wrapLines: false, fileWrapLinesOverride: false });
    await env.updateChangesPreferences({ wrapLinesOverride: true });

    await saveGlobalWrapLines({
      wrapLines: true,
      updateSettings: env.updateSettings,
      updateChangesPreferences: env.updateChangesPreferences,
    });

    const settings = await loadAppSettingsFromStorage(env.settingsDeps);
    const changes = await loadChangesPreferencesFromStorage(env.changesStorage);
    expect(settings.wrapLines).toBe(true);
    expect(settings.fileWrapLinesOverride).toBeNull();
    expect(changes.wrapLinesOverride).toBeNull();
    expect(
      resolveWrapLines({ global: settings.wrapLines, override: changes.wrapLinesOverride }),
    ).toBe(true);
    expect(
      resolveWrapLines({ global: settings.wrapLines, override: settings.fileWrapLinesOverride }),
    ).toBe(true);
  });

  it("keeps a surface toggled after the global change on its own choice", async () => {
    const env = setup();
    await saveGlobalWrapLines({
      wrapLines: true,
      updateSettings: env.updateSettings,
      updateChangesPreferences: env.updateChangesPreferences,
    });

    await env.updateSettings({ fileWrapLinesOverride: false });

    const settings = await loadAppSettingsFromStorage(env.settingsDeps);
    const changes = await loadChangesPreferencesFromStorage(env.changesStorage);
    expect(
      resolveWrapLines({ global: settings.wrapLines, override: settings.fileWrapLinesOverride }),
    ).toBe(false);
    expect(
      resolveWrapLines({ global: settings.wrapLines, override: changes.wrapLinesOverride }),
    ).toBe(true);
  });
});
