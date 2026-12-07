import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { createInMemoryKeyValueStorage } from "./fakes";
import {
  CHANGES_PREFERENCES_QUERY_KEY,
  CHANGES_PREFERENCES_STORAGE_KEY,
  DEFAULT_CHANGES_PREFERENCES,
  loadChangesPreferencesFromStorage,
  saveChangesPreferences,
} from "./storage";

describe("loadChangesPreferencesFromStorage", () => {
  it("defaults to unified layout with visible whitespace and writes the defaults back", async () => {
    const storage = createInMemoryKeyValueStorage();

    const result = await loadChangesPreferencesFromStorage(storage);

    expect(result).toEqual(DEFAULT_CHANGES_PREFERENCES);
    expect(storage.entries.get(CHANGES_PREFERENCES_STORAGE_KEY)).toBe(
      JSON.stringify(DEFAULT_CHANGES_PREFERENCES),
    );
  });

  it("migrates the legacy wrap-lines toggle into the new preferences object", async () => {
    const storage = createInMemoryKeyValueStorage({ "diff-wrap-lines": "true" });

    const result = await loadChangesPreferencesFromStorage(storage);

    expect(result).toEqual({
      layout: "unified",
      desktopTreeVisible: false,
      wrapLinesOverride: true,
      hideWhitespace: false,
      inlineDiff: false,
      commitsCollapsed: true,
      hideTestFiles: false,
    });
    expect(storage.entries.get(CHANGES_PREFERENCES_STORAGE_KEY)).toBe(JSON.stringify(result));
  });

  it("loads persisted layout and whitespace preferences without rewriting storage", async () => {
    const persisted = JSON.stringify({
      layout: "split",
      viewMode: "tree",
      hideWhitespace: true,
      wrapLines: false,
    });
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: persisted,
    });

    const result = await loadChangesPreferencesFromStorage(storage);

    expect(result).toEqual({
      layout: "split",
      desktopTreeVisible: true,
      hideWhitespace: true,
      wrapLinesOverride: null,
      inlineDiff: false,
      commitsCollapsed: true,
      hideTestFiles: false,
    });
    expect(storage.entries.get(CHANGES_PREFERENCES_STORAGE_KEY)).toBe(persisted);
    expect(storage.entries.size).toBe(1);
  });
});

describe("changes preferences commitsCollapsed", () => {
  it("collapses commits by default", () => {
    expect(DEFAULT_CHANGES_PREFERENCES.commitsCollapsed).toBe(true);
  });

  it("round-trips commitsCollapsed: false", async () => {
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: JSON.stringify({ commitsCollapsed: false }),
    });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.commitsCollapsed).toBe(false);
  });

  it("falls back to collapsed for invalid commitsCollapsed", async () => {
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: JSON.stringify({ commitsCollapsed: "nope" }),
    });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.commitsCollapsed).toBe(true);
  });
});

describe("changes preferences inlineDiff", () => {
  it("keeps inline diff disabled by default", () => {
    expect(DEFAULT_CHANGES_PREFERENCES.inlineDiff).toBe(false);
  });

  it("round-trips the inline diff preference", async () => {
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: JSON.stringify({ inlineDiff: true }),
    });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.inlineDiff).toBe(true);
  });
});

describe("saveChangesPreferences", () => {
  it("merges updates onto cached preferences and persists the result", async () => {
    const storage = createInMemoryKeyValueStorage();
    const queryClient = new QueryClient();
    queryClient.setQueryData(CHANGES_PREFERENCES_QUERY_KEY, DEFAULT_CHANGES_PREFERENCES);

    await saveChangesPreferences({
      queryClient,
      updates: { layout: "split", desktopTreeVisible: true, hideWhitespace: true },
      storage,
    });

    const expected = {
      ...DEFAULT_CHANGES_PREFERENCES,
      layout: "split",
      desktopTreeVisible: true,
      hideWhitespace: true,
    };
    expect(queryClient.getQueryData(CHANGES_PREFERENCES_QUERY_KEY)).toEqual(expected);
    expect(storage.entries.get(CHANGES_PREFERENCES_STORAGE_KEY)).toBe(JSON.stringify(expected));
  });

  it("falls back to defaults when the query cache has no prior preferences", async () => {
    const storage = createInMemoryKeyValueStorage();
    const queryClient = new QueryClient();

    await saveChangesPreferences({
      queryClient,
      updates: { wrapLinesOverride: true },
      storage,
    });

    const expected = { ...DEFAULT_CHANGES_PREFERENCES, wrapLinesOverride: true };
    expect(storage.entries.get(CHANGES_PREFERENCES_STORAGE_KEY)).toBe(JSON.stringify(expected));
  });
});

describe("changes preferences hideTestFiles", () => {
  it("shows test files by default", () => {
    expect(DEFAULT_CHANGES_PREFERENCES.hideTestFiles).toBe(false);
  });

  it("round-trips hideTestFiles: true", async () => {
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: JSON.stringify({ hideTestFiles: true }),
    });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.hideTestFiles).toBe(true);
  });
});

describe("changes preferences wrapLinesOverride", () => {
  it("follows the global setting by default", () => {
    expect(DEFAULT_CHANGES_PREFERENCES.wrapLinesOverride).toBeNull();
  });

  it("keeps a tab that wrapped before the global setting as wrapping", async () => {
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: JSON.stringify({ wrapLines: true }),
    });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.wrapLinesOverride).toBe(true);
    expect(prefs).not.toHaveProperty("wrapLines");
  });

  it("lets a tab that did not wrap follow the global setting", async () => {
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: JSON.stringify({ wrapLines: false }),
    });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.wrapLinesOverride).toBeNull();
  });

  it("lets a legacy disabled toggle follow the global setting", async () => {
    const storage = createInMemoryKeyValueStorage({ "diff-wrap-lines": "false" });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.wrapLinesOverride).toBeNull();
  });

  it.each([true, false, null])("round-trips the override %j", async (wrapLinesOverride) => {
    const storage = createInMemoryKeyValueStorage();
    const queryClient = new QueryClient();
    queryClient.setQueryData(CHANGES_PREFERENCES_QUERY_KEY, {
      ...DEFAULT_CHANGES_PREFERENCES,
      wrapLinesOverride: true,
    });

    await saveChangesPreferences({ queryClient, updates: { wrapLinesOverride }, storage });

    expect((await loadChangesPreferencesFromStorage(storage)).wrapLinesOverride).toBe(
      wrapLinesOverride,
    );
  });

  it("prefers the stored override to the former value once both exist", async () => {
    const storage = createInMemoryKeyValueStorage({
      [CHANGES_PREFERENCES_STORAGE_KEY]: JSON.stringify({
        wrapLines: true,
        wrapLinesOverride: null,
      }),
    });

    const prefs = await loadChangesPreferencesFromStorage(storage);

    expect(prefs.wrapLinesOverride).toBeNull();
  });
});
