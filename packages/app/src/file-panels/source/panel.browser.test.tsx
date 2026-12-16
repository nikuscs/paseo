import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  APP_SETTINGS_QUERY_KEY,
  DEFAULT_CLIENT_SETTINGS,
  type AppSettings,
} from "@/hooks/use-settings/storage";
import {
  CHANGES_PREFERENCES_QUERY_KEY,
  DEFAULT_CHANGES_PREFERENCES,
} from "@/hooks/use-changes-preferences/storage";
import { useGlobalWrapLines } from "@/hooks/use-wrap-lines";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import {
  createPaneFocusContextValue,
  PaneFocusProvider,
  PaneProvider,
  type PaneContextValue,
} from "@/panels/pane-context";
import type { BuiltinFilePanelProps } from "../panels";
import { FileHandle } from "../file/handle";
import { InMemoryFileSession } from "../file/testing";
import { TextFilePanel } from "./panel";
import { workspaceRef } from "@/workspace/ref";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const LONG_LINE = `export const message = "${"wrap these long lines ".repeat(12)}";\n`;
const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const noop = () => {};
const TAB = { setModified: noop } as unknown as BuiltinFilePanelProps["tab"];
const HOST = { id: "srv-1", label: "local" } as unknown as BuiltinFilePanelProps["host"];
const THEME = {} as BuiltinFilePanelProps["theme"];
const LAYOUT = { compact: false, platform: "web" } as BuiltinFilePanelProps["layout"];

const PANE_CONTEXT_VALUE: PaneContextValue = {
  workspace: workspaceRef("srv-1", "ws-1"),
  host: "main",
  tabId: "file-tab-1",
  target: { kind: "file", path: "src/app.ts" },
  state: null,
  openTab: noop,
  openPreferredTarget: noop,
  closeCurrentTab: noop,
  retargetCurrentTab: noop,
  setCurrentTabState: noop,
  openFileInWorkspace: noop,
  openImportSheet: noop,
};
const PANE_FOCUS = createPaneFocusContextValue({ isWorkspaceFocused: true, isPaneFocused: true });

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let setGlobalWrapLines: ((wrapLines: boolean) => void) | null = null;

beforeEach(async () => {
  vi.stubGlobal("React", React);
  await page.viewport(1000, 600);
  container = document.createElement("div");
  container.style.cssText = "width: 720px; height: 400px; display: flex; flex-direction: column;";
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

function GlobalWrapLinesHandle() {
  setGlobalWrapLines = useGlobalWrapLines().setWrapLines;
  return null;
}

const PARAMS = { "src/app.ts": { path: "src/app.ts" }, "README.md": { path: "README.md" } };

async function renderPanel(input: {
  path: keyof typeof PARAMS;
  global: boolean;
  override?: boolean | null;
}): Promise<QueryClient> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY, {
    ...DEFAULT_CLIENT_SETTINGS,
    wrapLines: input.global,
    fileWrapLinesOverride: input.override ?? null,
  });
  queryClient.setQueryData(CHANGES_PREFERENCES_QUERY_KEY, DEFAULT_CHANGES_PREFERENCES);
  const session = new InMemoryFileSession();
  session.put(input.path, LONG_LINE);
  const handle = new FileHandle(session, { cwd: "/repo", path: input.path }, `/repo/${input.path}`);
  handle.setObserving(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  act(() =>
    root?.render(
      <SafeAreaInsetsContext.Provider value={ZERO_INSETS}>
        <QueryClientProvider client={queryClient}>
          <CoreRegistriesProvider>
            <PaneProvider value={PANE_CONTEXT_VALUE}>
              <PaneFocusProvider value={PANE_FOCUS}>
                <GlobalWrapLinesHandle />
                <TextFilePanel
                  file={handle.file}
                  tab={TAB}
                  params={PARAMS[input.path]}
                  revision={0}
                  workspaceId="ws-1"
                  host={HOST}
                  theme={THEME}
                  layout={LAYOUT}
                />
              </PaneFocusProvider>
            </PaneProvider>
          </CoreRegistriesProvider>
        </QueryClientProvider>
      </SafeAreaInsetsContext.Provider>,
    ),
  );
  await expect.poll(() => document.querySelector(".cm-content") !== null).toBe(true);
  return queryClient;
}

function editorWraps(): boolean {
  return document.querySelector(".cm-content")?.classList.contains("cm-lineWrapping") ?? false;
}

function wrapToggle(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="file-toggle-wrap-lines"]');
}

function fileOverride(queryClient: QueryClient) {
  return queryClient.getQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY)?.fileWrapLinesOverride;
}

describe("file viewer Wrap lines", () => {
  it("follows the global setting until the toolbar toggles, and the global setting clears the toggle's choice", async () => {
    const queryClient = await renderPanel({ path: "src/app.ts", global: true });
    await expect.poll(editorWraps).toBe(true);
    expect(wrapToggle()?.getAttribute("aria-label")).toBe("Scroll long lines");

    act(() => wrapToggle()?.click());
    await expect.poll(editorWraps).toBe(false);
    expect(fileOverride(queryClient)).toBe(false);
    expect(wrapToggle()?.getAttribute("aria-label")).toBe("Wrap long lines");

    await act(async () => setGlobalWrapLines?.(true));
    await expect.poll(() => fileOverride(queryClient)).toBeNull();
    await expect.poll(editorWraps).toBe(true);
  });

  it("shows the file viewer's own choice over the global setting", async () => {
    await renderPanel({ path: "src/app.ts", global: false, override: true });
    await expect.poll(editorWraps).toBe(true);
  });

  it("keeps code lines when Wrap lines is off", async () => {
    await renderPanel({ path: "src/app.ts", global: false });
    await expect.poll(() => wrapToggle() !== null).toBe(true);
    expect(editorWraps()).toBe(false);
  });

  it("always wraps Markdown and offers no toggle for it", async () => {
    await renderPanel({ path: "README.md", global: false });
    act(() => document.querySelector<HTMLElement>('[data-testid="file-mode-source"]')?.click());
    await expect.poll(editorWraps).toBe(true);
    expect(wrapToggle()).toBeNull();
  });
});
