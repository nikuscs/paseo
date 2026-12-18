import React, { act, useState } from "react";
import { PortalProvider } from "@gorhom/portal";
import { createRegistriesRoot } from "@/core-actions/testing";
import { ViewportProvider } from "@/shell-layout/viewport-provider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import { DiffDocument } from "@/git/diff-document";
import { RetainedPanel } from "@/components/retained-panel";
import type { ToastApi } from "@/components/toast-host";
import { ToastApiProvider } from "@/contexts/toast-context";
import { DiffDocumentWorkspaceCacheProvider } from "@/git/diff-document/workspace-cache";
import { ChangesSurface } from "@/git/diff-pane";
import { daemonConfigQueryKey } from "@/data/daemon-config";
import {
  checkoutCommitFileDiffQueryKey,
  checkoutCommitsQueryKey,
  checkoutTurnsQueryKey,
  checkoutDiffQueryKey,
  checkoutStatusQueryKey,
} from "@/git/query-keys";
import {
  resetWorkingDiffComparisons,
  resolveWorkingDiffComparison,
  selectWorkingDiffComparison,
} from "@/git/working-diff-comparison";
import { DIFF_COMMIT_CHOICES, DIFF_TURN_CHOICES } from "@/git/working-diff-comparison/compare";
import { commitDiffPanelRegistration } from "@/panels/diff-panel";
import { defaultChangesState, type ChangesState } from "@/panels/changes/state";
import { PaneFocusProvider, PaneProvider, type PaneContextValue } from "@/panels/pane-context";
import { workspaceRef } from "@/workspace/ref";
import {
  addReviewDraftComment,
  buildReviewDraftKey,
  getReviewDraftComments,
  resetReviewDraftStore,
} from "@/review";
import {
  parseWorkspaceFileDragPayload,
  WORKSPACE_FILE_DRAG_MIME,
} from "@/attachments/workspace-file-drag";
import { useSessionStore } from "@/stores/session-store";
import {
  CHANGES_PREFERENCES_QUERY_KEY,
  DEFAULT_CHANGES_PREFERENCES,
  type ChangesPreferences,
} from "@/hooks/use-changes-preferences/storage";
import {
  APP_SETTINGS_QUERY_KEY,
  DEFAULT_CLIENT_SETTINGS,
  type AppSettings,
} from "@/hooks/use-settings/storage";
import { useGlobalWrapLines } from "@/hooks/use-wrap-lines";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SAMPLE_FILE: ParsedDiffFile = {
  path: "src/app.ts",
  isNew: false,
  isDeleted: false,
  additions: 1,
  deletions: 1,
  hunks: [
    {
      oldStart: 1,
      oldCount: 2,
      newStart: 1,
      newCount: 2,
      lines: [
        { type: "header", content: "@@ -1,2 +1,2 @@" },
        { type: "context", content: "const a = 1;" },
        { type: "remove", content: "const b = 2;" },
        { type: "add", content: "const b = 3;" },
      ],
    },
  ],
};

const SECOND_FILE: ParsedDiffFile = {
  path: "src/second.ts",
  isNew: false,
  isDeleted: false,
  additions: 12,
  deletions: 0,
  hunks: [
    {
      oldStart: 1,
      oldCount: 1,
      newStart: 1,
      newCount: 13,
      lines: [
        { type: "header", content: "@@ -1,1 +1,13 @@" },
        { type: "context", content: "export const start = 0;" },
        ...Array.from({ length: 12 }, (_, idx) => ({
          type: "add" as const,
          content: `export const line_${idx} = ${idx};`,
        })),
      ],
    },
  ],
};

const TALL_SAMPLE_FILE: ParsedDiffFile = {
  ...SAMPLE_FILE,
  hunks: [
    {
      oldStart: 1,
      oldCount: 1,
      newStart: 1,
      newCount: 41,
      lines: [
        { type: "header", content: "@@ -1,1 +1,41 @@" },
        { type: "add", content: `export const wide_line = "${"x".repeat(220)}";` },
        ...Array.from({ length: 40 }, (_, idx) => ({
          type: "add" as const,
          content: `export const row_${idx} = ${idx};`,
        })),
      ],
    },
  ],
};

const SILENT_TOASTS: ToastApi = {
  show: () => () => {},
  copied: () => {},
  error: () => {},
};

const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const BOTTOM_CLEARANCE_INSETS = { top: 0, right: 0, bottom: 80, left: 0 };

const COMMIT_PANE_CONTEXT: PaneContextValue = {
  workspace: workspaceRef("srv-1", "ws-1"),
  host: "main",
  tabId: "commit-tab",
  target: { kind: "commit_diff", sha: "abc1234" },
  openTab: () => {},
  openPreferredTarget: () => {},
  closeCurrentTab: () => {},
  retargetCurrentTab: () => {},
  setCurrentTabState: () => {},
  openFileInWorkspace: () => {},
  openImportSheet: () => {},
};

const FOCUSED_PANE = {
  isWorkspaceFocused: true,
  isPaneFocused: true,
  isInteractive: true,
  focusPane: () => {},
};

function TestProviders({
  queryClient,
  withBottomClearance = false,
  children,
}: {
  queryClient: QueryClient;
  withBottomClearance?: boolean;
  children: React.ReactNode;
}) {
  return (
    <SafeAreaInsetsContext.Provider
      value={withBottomClearance ? BOTTOM_CLEARANCE_INSETS : ZERO_INSETS}
    >
      <ViewportProvider>
        <QueryClientProvider client={queryClient}>
          <ToastApiProvider api={SILENT_TOASTS}>
            <PortalProvider>
              <DiffDocumentWorkspaceCacheProvider>{children}</DiffDocumentWorkspaceCacheProvider>
            </PortalProvider>
          </ToastApiProvider>
        </QueryClientProvider>
      </ViewportProvider>
    </SafeAreaInsetsContext.Provider>
  );
}

let root: ReturnType<typeof createRegistriesRoot> | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  vi.stubGlobal("React", React);
  resetReviewDraftStore();
  resetWorkingDiffComparisons();
  useSessionStore.setState((state) => ({ ...state, sessions: {} }));
  container = document.createElement("div");
  container.style.cssText = "width: 900px; height: 700px; display: flex; flex-direction: column;";
  document.body.appendChild(container);
  root = createRegistriesRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  resetReviewDraftStore();
  resetWorkingDiffComparisons();
  useSessionStore.setState((state) => ({ ...state, sessions: {} }));
  vi.unstubAllGlobals();
});

function seedWorkingDiffQueryClient(files: ParsedDiffFile[] = [SAMPLE_FILE]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(checkoutStatusQueryKey("srv-1", "/repo"), {
    requestId: "status-1",
    cwd: "/repo",
    isGit: true,
    hasRemote: false,
    currentBranch: "main",
    baseRef: "origin/main",
    comparisonBaseRef: "origin/main",
    remoteUrl: null,
    error: null,
  });
  queryClient.setQueryData(
    checkoutDiffQueryKey("srv-1", "/repo", "uncommitted", undefined, false),
    {
      requestId: "diff-1",
      cwd: "/repo",
      files,
      error: null,
    },
  );
  return queryClient;
}

const TOUCH_TEST_FILES: ParsedDiffFile[] = [TALL_SAMPLE_FILE];
const TOUCH_TEST_DISPLAY_PREFERENCES = {
  layout: "unified" as const,
  wrapLines: false,
  codeFontSize: 12,
  monoFontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
};
const TOUCH_TEST_OVERLAY_STYLE: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 100,
};
const EMPTY_COMMENTS_BY_TARGET = new Map();
const NOOP = () => {};

interface TouchOverlayLog {
  startedKeys: string[];
  overlayClicks: number;
}

function createTouchOverlayLog(): TouchOverlayLog {
  return { startedKeys: [], overlayClicks: 0 };
}

function TouchReviewOverlayHarness({
  queryClient,
  log,
}: {
  queryClient: QueryClient;
  log: TouchOverlayLog;
}) {
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [collapsedPaths, setCollapsedPaths] = useState<string[]>([]);
  const showOverlayOnNextFrame = React.useCallback(() => {
    setOverlayVisible(true);
  }, []);
  const handleOverlayClick = React.useCallback(() => {
    log.overlayClicks += 1;
  }, [log]);
  const collapseState = React.useMemo(
    () => ({ paths: collapsedPaths, onChange: setCollapsedPaths }),
    [collapsedPaths],
  );
  const mode = React.useMemo(
    () => ({
      kind: "working" as const,
      reviewActions: {
        commentsByTarget: EMPTY_COMMENTS_BY_TARGET,
        editor: null,
        openEditor: null,
        canCommentOnRange: false,
        onChangeEditorBody: NOOP,
        onStartComment: (target: { key: string }) => {
          log.startedKeys.push(target.key);
          requestAnimationFrame(showOverlayOnNextFrame);
        },
        onEditComment: NOOP,
        onCancelEditor: NOOP,
        onSaveEditor: NOOP,
        onDeleteComment: NOOP,
      },
    }),
    [log, showOverlayOnNextFrame],
  );
  return (
    <TestProviders queryClient={queryClient}>
      <DiffDocument
        files={TOUCH_TEST_FILES}
        displayPreferences={TOUCH_TEST_DISPLAY_PREFERENCES}
        collapseState={collapseState}
        mode={mode}
      />
      {overlayVisible ? (
        <button
          type="button"
          data-testid="mounted-review-overlay"
          onClick={handleOverlayClick}
          style={TOUCH_TEST_OVERLAY_STYLE}
        >
          Overlay
        </button>
      ) : null}
    </TestProviders>
  );
}

const TEST_WORKSPACE = workspaceRef("srv-1", "ws-1");

describe("inactive DiffDocument unmounting", () => {
  it("unmounts DiffDocument when its RetainedPanel becomes inactive while preserving collapse and review draft state", async () => {
    const queryClient = seedWorkingDiffQueryClient();
    const reviewDraftKey = buildReviewDraftKey({
      serverId: "srv-1",
      workspaceId: "ws-1",
      cwd: "/repo",
      mode: "uncommitted",
      baseRef: "origin/main",
      ignoreWhitespace: false,
    });
    addReviewDraftComment({
      key: reviewDraftKey,
      comment: {
        filePath: "src/app.ts",
        side: "new",
        lineNumber: 2,
        body: "Keep this draft comment across panel switch",
      },
    });

    function Host({ active }: { active: boolean }) {
      const [changesState, setChangesState] = useState<ChangesState>(() => ({
        ...defaultChangesState,
        collapsedFilePaths: ["src/app.ts"],
      }));
      return (
        <TestProviders queryClient={queryClient}>
          <RetainedPanel active={active}>
            <ChangesSurface
              workspace={TEST_WORKSPACE}
              cwd="/repo"
              presentation="diff"
              state={changesState}
              onStateChange={setChangesState}
            />
          </RetainedPanel>
        </TestProviders>
      );
    }

    act(() => root?.render(<Host active />));
    await expect
      .poll(() => container?.querySelector('[data-testid="git-diff-canvas-root"]') !== null)
      .toBe(true);
    await expect
      .poll(() => container?.querySelector('[data-testid="diff-file-0"]') !== null)
      .toBe(true);

    await act(async () => {
      root?.render(<Host active={false} />);
    });
    expect(container?.querySelector('[data-testid="git-diff-canvas-root"]')).toBeNull();
    expect(container?.querySelector('[data-testid="diff-file-0"]')).toBeNull();
    expect(getReviewDraftComments(reviewDraftKey)).toHaveLength(1);
    expect(getReviewDraftComments(reviewDraftKey)?.[0]?.body).toBe(
      "Keep this draft comment across panel switch",
    );

    await act(async () => {
      root?.render(<Host active />);
    });
    await expect
      .poll(() => container?.querySelector('[data-testid="git-diff-canvas-root"]') !== null)
      .toBe(true);
    await expect
      .poll(() => container?.querySelector('[data-testid="diff-file-0"]') !== null)
      .toBe(true);
    expect(getReviewDraftComments(reviewDraftKey)).toHaveLength(1);
  });

  it("unmounts CommitDiffPanel DiffDocument when its RetainedPanel becomes inactive", async () => {
    useSessionStore.setState((state) => ({
      ...state,
      sessions: {
        ...state.sessions,
        "srv-1": {
          serverInfo: {
            features: {
              commitsList: true,
              commitBaseClassification: true,
            },
          },
          workspaces: new Map([
            [
              "ws-1",
              {
                id: "ws-1",
                workspaceDirectory: "/repo",
              },
            ],
          ]),
        } as unknown as (typeof state.sessions)[string],
      },
    }));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(checkoutCommitsQueryKey("srv-1", "/repo"), {
      baseRef: "origin/main",
      commits: [
        {
          sha: "abc1234",
          shortSha: "abc1234",
          subject: "Initial commit",
          authorName: "Test",
          authorEmail: "test@example.com",
          authoredAt: "2026-01-01T00:00:00Z",
          isOnBase: false,
          files: [
            {
              path: "src/app.ts",
              oldPath: null,
              status: "modified",
              additions: 1,
              deletions: 1,
            },
          ],
        },
      ],
    });
    queryClient.setQueryData(
      checkoutCommitFileDiffQueryKey("srv-1", "/repo", "abc1234", "src/app.ts"),
      {
        requestId: "commit-file-1",
        cwd: "/repo",
        sha: "abc1234",
        path: "src/app.ts",
        file: SAMPLE_FILE,
        error: null,
      },
    );

    const CommitDiffPanel = commitDiffPanelRegistration.component;

    function Host({ active }: { active: boolean }) {
      return (
        <TestProviders queryClient={queryClient}>
          <PaneProvider value={COMMIT_PANE_CONTEXT}>
            <PaneFocusProvider value={FOCUSED_PANE}>
              <RetainedPanel active={active}>
                <CommitDiffPanel />
              </RetainedPanel>
            </PaneFocusProvider>
          </PaneProvider>
        </TestProviders>
      );
    }

    act(() => root?.render(<Host active />));
    await expect
      .poll(() => container?.querySelector('[data-testid="git-diff-canvas-root"]') !== null)
      .toBe(true);

    await act(async () => {
      root?.render(<Host active={false} />);
    });
    expect(container?.querySelector('[data-testid="git-diff-canvas-root"]')).toBeNull();

    await act(async () => {
      root?.render(<Host active />);
    });
    await expect
      .poll(() => container?.querySelector('[data-testid="git-diff-canvas-root"]') !== null)
      .toBe(true);
  });

  it("preserves vertical (including bottom inset), horizontal, and consumed focusPath across unmount/remount", async () => {
    const queryClient = seedWorkingDiffQueryClient([TALL_SAMPLE_FILE, SECOND_FILE]);
    // Horizontal scroll only exists with unwrapped lines; wrapping is the default.
    queryClient.setQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY, {
      ...DEFAULT_CLIENT_SETTINGS,
      wrapLines: false,
    });
    let latestState: ChangesState = {
      ...defaultChangesState,
      collapsedFilePaths: ["src/second.ts"],
    };

    function Host({ active, collapsed }: { active: boolean; collapsed: string[] }) {
      const [changesState, setChangesState] = useState<ChangesState>(() => ({
        ...defaultChangesState,
        collapsedFilePaths: collapsed,
      }));
      latestState = changesState;
      return (
        <TestProviders queryClient={queryClient} withBottomClearance>
          <RetainedPanel active={active}>
            <ChangesSurface
              workspace={TEST_WORKSPACE}
              cwd="/repo"
              presentation="diff"
              focusPath="src/second.ts"
              focusRequestId={42}
              state={changesState}
              onStateChange={setChangesState}
            />
          </RetainedPanel>
        </TestProviders>
      );
    }

    act(() => root?.render(<Host active collapsed={["src/second.ts"]} />));
    await expect
      .poll(() => container?.querySelector('[data-testid="diff-file-1"]') !== null)
      .toBe(true);
    // Consuming focusPath expands the previously collapsed focused file once.
    await expect.poll(() => latestState.collapsedFilePaths).toEqual([]);

    // Expand via focusPath, collapse the file via header click, then scroll vertically to bottom
    // inset clearance and horizontally inside the wide file.
    await expect
      .poll(() => container?.querySelector('[data-testid="diff-file-1-toggle"]') !== null)
      .toBe(true);
    await page.getByTestId("diff-file-1-toggle").click({ position: { x: 40, y: 14 } });
    await expect.poll(() => latestState.collapsedFilePaths).toEqual(["src/second.ts"]);

    const scroller = container?.querySelector<HTMLDivElement>('[data-testid="git-diff-scroll"]');
    expect(scroller).not.toBeNull();
    await expect
      .poll(() => (scroller?.scrollHeight ?? 0) > (scroller?.clientHeight ?? 0))
      .toBe(true);
    const maxBottomScroll = scroller!.scrollHeight - scroller!.clientHeight;
    expect(maxBottomScroll).toBeGreaterThan(80);
    act(() => {
      scroller!.scrollTop = maxBottomScroll;
      scroller!.dispatchEvent(new Event("scroll"));
    });
    await expect.poll(() => scroller?.scrollTop ?? 0).toBe(maxBottomScroll);

    const hScroller = container?.querySelector<HTMLDivElement>(
      '[data-testid="diff-file-0-horizontal-scroll"]',
    );
    expect(hScroller).not.toBeNull();
    await expect
      .poll(() => (hScroller?.scrollWidth ?? 0) > (hScroller?.clientWidth ?? 0))
      .toBe(true);
    act(() => {
      hScroller!.scrollLeft = 140;
      hScroller!.dispatchEvent(new Event("scroll"));
    });
    await expect.poll(() => hScroller?.scrollLeft ?? 0).toBe(140);

    // Switch away (unmounts DiffDocument), then return.
    await act(async () => {
      root?.render(<Host active={false} collapsed={latestState.collapsedFilePaths} />);
    });
    expect(container?.querySelector('[data-testid="git-diff-canvas-root"]')).toBeNull();

    await act(async () => {
      root?.render(<Host active collapsed={latestState.collapsedFilePaths} />);
    });
    await expect
      .poll(() => container?.querySelector('[data-testid="diff-file-1"]') !== null)
      .toBe(true);
    const restoredScroller = container?.querySelector<HTMLDivElement>(
      '[data-testid="git-diff-scroll"]',
    );
    await expect.poll(() => restoredScroller?.scrollTop ?? 0).toBe(maxBottomScroll);
    const restoredHScroller = container?.querySelector<HTMLDivElement>(
      '[data-testid="diff-file-0-horizontal-scroll"]',
    );
    await expect.poll(() => restoredHScroller?.scrollLeft ?? 0).toBe(140);
    // Consumed focusPath must not re-expand src/second.ts on remount.
    expect(latestState.collapsedFilePaths).toEqual(["src/second.ts"]);
  });

  it("starts a review comment on touch tap without emitting a trailing click onto overlays", async () => {
    await page.viewport(390, 844);
    if (!container || !root) {
      throw new Error("Expected beforeEach container and root");
    }
    container.style.cssText = "position: fixed; inset: 0; display: flex; flex-direction: column;";

    const queryClient = seedWorkingDiffQueryClient([TALL_SAMPLE_FILE]);
    const touchLog = createTouchOverlayLog();

    act(() => root?.render(<TouchReviewOverlayHarness queryClient={queryClient} log={touchLog} />));
    await expect
      .poll(() => container?.querySelector('[data-testid="diff-file-0-body"]') !== null)
      .toBe(true);

    const body = container.querySelector('[data-testid="diff-file-0-body"]');
    const canvas = container.querySelector('[data-testid="git-diff-canvas"]');
    if (!(body instanceof HTMLElement) || !(canvas instanceof HTMLElement)) {
      throw new Error("Expected rendered diff body and canvas");
    }
    const bounds = body.getBoundingClientRect();
    const fontSize = Number.parseFloat(getComputedStyle(canvas).fontSize);
    const tapX = bounds.left + 120;
    const tapY = bounds.top + Math.round(fontSize * 1.5) * 3.5;
    const frame = window.frameElement?.getBoundingClientRect();
    const scale = frame ? frame.width / window.innerWidth : 1;
    const pageX = (frame?.left ?? 0) + tapX * scale;
    const pageY = (frame?.top ?? 0) + tapY * scale;

    let documentClicks = 0;
    const onDocumentClick = () => {
      documentClicks += 1;
    };
    document.addEventListener("click", onDocumentClick, { capture: true });

    const session = cdp();
    try {
      await session.send("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 1,
      });
      // Tapping an added line starts a review comment without emitting a ghost click onto the overlay.
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: pageX, y: pageY }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await expect
        .poll(() => document.querySelector('[data-testid="mounted-review-overlay"]') !== null)
        .toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 120));
    } finally {
      document.removeEventListener("click", onDocumentClick, { capture: true });
      await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    }

    expect(touchLog.startedKeys).toHaveLength(1);
    expect(documentClicks).toBe(0);
    expect(touchLog.overlayClicks).toBe(0);
  });
});

function ignoreStateChange(): void {}

describe("diff mode menu", () => {
  function seedCommitChoices(queryClient: QueryClient) {
    useSessionStore.setState((state) => ({
      ...state,
      sessions: {
        ...state.sessions,
        "srv-1": {
          serverInfo: {
            features: { diffSubscription: true, commitsList: true, commitBaseClassification: true },
          },
        } as unknown as (typeof state.sessions)[string],
      },
    }));
    queryClient.setQueryData(
      [...checkoutCommitsQueryKey("srv-1", "/repo"), "min", DIFF_COMMIT_CHOICES],
      {
        baseRef: "origin/main",
        commits: [
          {
            sha: "b".repeat(40),
            shortSha: "bbbbbbb",
            subject: "Tighten the parser",
            authorName: "Test",
            authorDate: "2026-01-02T00:00:00Z",
            isOnRemote: false,
            isOnBase: false,
            parentShas: ["a".repeat(40)],
            files: [],
          },
          {
            sha: "a".repeat(40),
            shortSha: "aaaaaaa",
            subject: "Initial commit",
            authorName: "Test",
            authorDate: "2026-01-01T00:00:00Z",
            isOnRemote: true,
            isOnBase: true,
            parentShas: [],
            files: [],
          },
        ],
      },
    );
  }

  function seedTurnChoices(queryClient: QueryClient) {
    useSessionStore.setState((state) => ({
      ...state,
      sessions: {
        ...state.sessions,
        "srv-1": {
          agents: new Map(),
          serverInfo: { features: { diffSubscription: true, checkoutTurns: true } },
        } as unknown as (typeof state.sessions)[string],
      },
    }));
    queryClient.setQueryData(
      [...checkoutTurnsQueryKey("srv-1", "/repo"), "limit", DIFF_TURN_CHOICES],
      [
        {
          agentId: "agent-1",
          turnId: "turn-2",
          agentTitle: "Fix login",
          prompt: "Make the login button work",
          startedAt: "2026-01-02T00:00:00Z",
          endedAt: null,
          startRev: "c".repeat(40),
          endRev: null,
        },
        {
          agentId: "agent-1",
          turnId: "turn-1",
          agentTitle: null,
          prompt: "Add a login page",
          startedAt: "2026-01-01T00:00:00Z",
          endedAt: "2026-01-01T00:10:00Z",
          startRev: "a".repeat(40),
          endRev: "c".repeat(40),
        },
      ],
    );
  }

  function renderChangesSurface(queryClient: QueryClient) {
    act(() =>
      root?.render(
        <TestProviders queryClient={queryClient}>
          <ChangesSurface
            workspace={TEST_WORKSPACE}
            cwd="/repo"
            presentation="tree"
            state={defaultChangesState}
            onStateChange={ignoreStateChange}
          />
        </TestProviders>,
      ),
    );
  }

  function byTestId(testID: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-testid="${testID}"]`);
  }

  it("picks a commit from the Commit… page and names it on the trigger", async () => {
    await page.viewport(1280, 900);
    const queryClient = seedWorkingDiffQueryClient();
    seedCommitChoices(queryClient);

    act(() =>
      root?.render(
        <TestProviders queryClient={queryClient}>
          <ChangesSurface
            workspace={TEST_WORKSPACE}
            cwd="/repo"
            presentation="tree"
            state={defaultChangesState}
            onStateChange={ignoreStateChange}
          />
        </TestProviders>,
      ),
    );
    await expect.poll(() => byTestId("changes-diff-status-trigger") !== null).toBe(true);

    act(() => byTestId("changes-diff-status-trigger")?.click());
    await expect.poll(() => byTestId("changes-diff-mode-last-commit") !== null).toBe(true);
    act(() => byTestId("changes-diff-mode-commit")?.click());
    await expect.poll(() => byTestId("changes-diff-commit-aaaaaaa") !== null).toBe(true);
    expect(byTestId("changes-diff-commit-bbbbbbb")?.textContent).toContain("Tighten the parser");

    act(() => byTestId("changes-diff-commit-aaaaaaa")?.click());

    await expect
      .poll(() =>
        resolveWorkingDiffComparison({ serverId: "srv-1", workspaceId: "ws-1", cwd: "/repo" }),
      )
      .toEqual({
        kind: "commit",
        commit: {
          sha: "a".repeat(40),
          shortSha: "aaaaaaa",
          subject: "Initial commit",
          parentRev: null,
        },
      });
    await expect
      .poll(() => byTestId("changes-diff-status-trigger")?.textContent)
      .toContain("Commit aaaaaaa");
  });

  it("offers only the working-tree modes when the host cannot diff revisions", async () => {
    const queryClient = seedWorkingDiffQueryClient();

    act(() =>
      root?.render(
        <TestProviders queryClient={queryClient}>
          <ChangesSurface
            workspace={TEST_WORKSPACE}
            cwd="/repo"
            presentation="tree"
            state={defaultChangesState}
            onStateChange={ignoreStateChange}
          />
        </TestProviders>,
      ),
    );
    await expect.poll(() => byTestId("changes-diff-status-trigger") !== null).toBe(true);

    act(() => byTestId("changes-diff-status-trigger")?.click());
    await expect.poll(() => byTestId("changes-diff-mode-committed") !== null).toBe(true);
    expect(byTestId("changes-diff-mode-last-commit")).toBeNull();
    expect(byTestId("changes-diff-mode-commit")).toBeNull();
  });
  it("picks a turn from the Turn… page and names it on the trigger", async () => {
    await page.viewport(1280, 900);
    const queryClient = seedWorkingDiffQueryClient();
    seedTurnChoices(queryClient);
    renderChangesSurface(queryClient);
    await expect.poll(() => byTestId("changes-diff-status-trigger") !== null).toBe(true);

    act(() => byTestId("changes-diff-status-trigger")?.click());
    await expect.poll(() => byTestId("changes-diff-mode-last-turn") !== null).toBe(true);
    act(() => byTestId("changes-diff-mode-turn")?.click());
    await expect.poll(() => byTestId("changes-diff-turn-turn-1") !== null).toBe(true);
    expect(byTestId("changes-diff-turn-turn-2")?.textContent).toContain(
      "Make the login button work",
    );
    expect(byTestId("changes-diff-turn-turn-2")?.textContent).toContain("Running");

    act(() => byTestId("changes-diff-turn-turn-2")?.click());

    await expect
      .poll(() =>
        resolveWorkingDiffComparison({ serverId: "srv-1", workspaceId: "ws-1", cwd: "/repo" }),
      )
      .toEqual({
        kind: "turn",
        turn: {
          agentId: "agent-1",
          turnId: "turn-2",
          agentTitle: "Fix login",
          startRev: "c".repeat(40),
          endRev: null,
        },
      });
    await expect
      .poll(() => byTestId("changes-diff-status-trigger")?.textContent)
      .toContain("Turn: Fix login");
  });

  it("hides the turn modes when the host cannot list turns", async () => {
    const queryClient = seedWorkingDiffQueryClient();
    seedCommitChoices(queryClient);
    renderChangesSurface(queryClient);
    await expect.poll(() => byTestId("changes-diff-status-trigger") !== null).toBe(true);

    act(() => byTestId("changes-diff-status-trigger")?.click());
    await expect.poll(() => byTestId("changes-diff-mode-last-commit") !== null).toBe(true);
    expect(byTestId("changes-diff-mode-last-turn")).toBeNull();
    expect(byTestId("changes-diff-mode-turn")).toBeNull();
  });
  it("hides the turn modes when the host has turn snapshots off", async () => {
    const queryClient = seedWorkingDiffQueryClient();
    seedTurnChoices(queryClient);
    queryClient.setQueryData(daemonConfigQueryKey("srv-1"), { turnCheckpoints: false });
    renderChangesSurface(queryClient);
    await expect.poll(() => byTestId("changes-diff-status-trigger") !== null).toBe(true);

    act(() => byTestId("changes-diff-status-trigger")?.click());
    await expect.poll(() => byTestId("changes-diff-mode-uncommitted") !== null).toBe(true);
    expect(byTestId("changes-diff-mode-last-turn")).toBeNull();
    expect(byTestId("changes-diff-mode-turn")).toBeNull();
  });
});

describe("Changes options menu Collapse all and Expand all", () => {
  const NESTED_FILE: ParsedDiffFile = { ...SAMPLE_FILE, path: "src/lib/util.ts" };
  const DOCS_FILE: ParsedDiffFile = { ...SAMPLE_FILE, path: "docs/readme.md" };

  function byTestId(testID: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-testid="${testID}"]`);
  }

  function renderStateful(
    queryClient: QueryClient,
    presentation: "tree" | "combined",
  ): { state: () => ChangesState } {
    let latest: ChangesState = defaultChangesState;
    function Host() {
      const [state, setState] = useState<ChangesState>(defaultChangesState);
      latest = state;
      return (
        <TestProviders queryClient={queryClient}>
          <ChangesSurface
            workspace={TEST_WORKSPACE}
            cwd="/repo"
            presentation={presentation}
            state={state}
            onStateChange={setState}
          />
        </TestProviders>
      );
    }
    act(() => root?.render(<Host />));
    return { state: () => latest };
  }

  async function pick(testID: string) {
    act(() => byTestId("changes-options-menu")?.click());
    await expect.poll(() => byTestId(testID) !== null).toBe(true);
    act(() => byTestId(testID)?.click());
  }

  it("folds and unfolds every tree folder from the tree menu", async () => {
    await page.viewport(1280, 900);
    const queryClient = seedWorkingDiffQueryClient([SAMPLE_FILE, NESTED_FILE, DOCS_FILE]);
    const host = renderStateful(queryClient, "tree");
    await expect.poll(() => byTestId("diff-folder-src") !== null).toBe(true);

    await pick("changes-collapse-all-folders");
    await expect
      .poll(() => [...host.state().collapsedFolderPaths].sort())
      .toEqual(["docs", "src", "src/lib"]);

    await pick("changes-expand-all-folders");
    await expect.poll(() => host.state().collapsedFolderPaths).toEqual([]);
  });

  it("offers Collapse all files and Expand all files as two rows in the combined menu", async () => {
    await page.viewport(1280, 900);
    const queryClient = seedWorkingDiffQueryClient([SAMPLE_FILE, SECOND_FILE]);
    const host = renderStateful(queryClient, "combined");
    await expect.poll(() => byTestId("diff-file-1") !== null).toBe(true);

    await pick("changes-collapse-all-files");
    await expect
      .poll(() => [...host.state().collapsedFilePaths].sort())
      .toEqual(["src/app.ts", "src/second.ts"]);

    act(() => byTestId("changes-options-menu")?.click());
    await expect.poll(() => byTestId("changes-expand-all-files") !== null).toBe(true);
    expect(byTestId("changes-collapse-all-files")).not.toBeNull();
    act(() => byTestId("changes-expand-all-files")?.click());
    await expect.poll(() => host.state().collapsedFilePaths).toEqual([]);
  });
});

describe("Changes tab Wrap lines", () => {
  const WIDE_FILE: ParsedDiffFile = {
    ...SAMPLE_FILE,
    hunks: [
      {
        oldStart: 1,
        oldCount: 1,
        newStart: 1,
        newCount: 2,
        lines: [
          { type: "header", content: "@@ -1,1 +1,2 @@" },
          { type: "context", content: "const a = 1;" },
          {
            type: "add",
            content: `export const message = "${"wrap these long lines ".repeat(12)}";`,
          },
        ],
      },
    ],
  };
  let setGlobalWrapLines: ((wrapLines: boolean) => void) | null = null;

  function GlobalWrapLinesHandle() {
    setGlobalWrapLines = useGlobalWrapLines().setWrapLines;
    return null;
  }

  function seed(input: { global: boolean; override: boolean | null }) {
    const queryClient = seedWorkingDiffQueryClient([WIDE_FILE]);
    queryClient.setQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY, {
      ...DEFAULT_CLIENT_SETTINGS,
      wrapLines: input.global,
    });
    queryClient.setQueryData<ChangesPreferences>(CHANGES_PREFERENCES_QUERY_KEY, {
      ...DEFAULT_CHANGES_PREFERENCES,
      wrapLinesOverride: input.override,
    });
    return queryClient;
  }

  async function render(queryClient: QueryClient) {
    await page.viewport(1280, 900);
    act(() =>
      root?.render(
        <TestProviders queryClient={queryClient}>
          <GlobalWrapLinesHandle />
          <ChangesSurface
            workspace={TEST_WORKSPACE}
            cwd="/repo"
            presentation="diff"
            state={defaultChangesState}
            onStateChange={ignoreStateChange}
          />
        </TestProviders>,
      ),
    );
  }

  /** The toggle names what it will do: "Scroll long lines" while the diff wraps. */
  function wrapsLines(): boolean | null {
    const label = document
      .querySelector('[data-testid="changes-toggle-wrap-lines"]')
      ?.getAttribute("aria-label");
    return label === undefined || label === null ? null : label === "Scroll long lines";
  }

  function override(queryClient: QueryClient) {
    return queryClient.getQueryData<ChangesPreferences>(CHANGES_PREFERENCES_QUERY_KEY)
      ?.wrapLinesOverride;
  }

  it("follows the global setting until the tab toggles, and the global setting clears the tab's choice", async () => {
    const queryClient = seed({ global: true, override: null });
    await render(queryClient);
    await expect.poll(wrapsLines).toBe(true);
    await expect
      .poll(() => container?.querySelector('[data-testid="diff-file-0"]') !== null)
      .toBe(true);
    await page.screenshot({ path: "__screenshots__/wrap-lines/changes-wrapped.png" });

    act(() =>
      document.querySelector<HTMLElement>('[data-testid="changes-toggle-wrap-lines"]')?.click(),
    );
    await expect.poll(wrapsLines).toBe(false);
    expect(override(queryClient)).toBe(false);
    expect(queryClient.getQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY)?.wrapLines).toBe(true);
    await page.screenshot({ path: "__screenshots__/wrap-lines/changes-unwrapped.png" });

    await act(async () => setGlobalWrapLines?.(true));
    await expect.poll(() => override(queryClient)).toBeNull();
    await expect.poll(wrapsLines).toBe(true);
  });

  it("shows the tab's own choice over the global setting", async () => {
    const queryClient = seed({ global: false, override: true });
    await render(queryClient);
    await expect.poll(wrapsLines).toBe(true);
  });
});

describe("ChangesSurface worktree path translation", () => {
  function seedWorktreeSession(duplicateFileEntry: ReturnType<typeof vi.fn>) {
    useSessionStore.setState((state) => ({
      ...state,
      sessions: {
        ...state.sessions,
        "srv-1": {
          serverInfo: {
            features: {
              fsEntryDuplicate: true,
            },
          },
          client: {
            duplicateFileEntry,
          },
          workspaces: new Map(),
        } as unknown as (typeof state.sessions)[string],
      },
    }));
  }

  function seedSurfaceQueries(input: {
    cwd: string;
    repoRoot: string;
    worktreeRelativeCwd: string | null;
    files: ParsedDiffFile[];
  }) {
    selectWorkingDiffComparison({
      serverId: "srv-1",
      workspaceId: "ws-1",
      cwd: input.cwd,
      comparison: { kind: "uncommitted" },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(checkoutStatusQueryKey("srv-1", input.cwd), {
      requestId: "status-1",
      cwd: input.cwd,
      isGit: true,
      hasRemote: false,
      repoRoot: input.repoRoot,
      worktreeRelativeCwd: input.worktreeRelativeCwd,
      currentBranch: "main",
      baseRef: "origin/main",
      comparisonBaseRef: "origin/main",
      remoteUrl: null,
      error: null,
    });
    queryClient.setQueryData(
      checkoutDiffQueryKey("srv-1", input.cwd, "uncommitted", undefined, false),
      {
        requestId: "diff-1",
        cwd: input.cwd,
        files: input.files,
        error: null,
      },
    );
    return queryClient;
  }

  function readDragPayload(element: Element): ReturnType<typeof parseWorkspaceFileDragPayload> {
    const dataTransfer = new DataTransfer();
    element.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }),
    );
    return parseWorkspaceFileDragPayload(dataTransfer.getData(WORKSPACE_FILE_DRAG_MIME));
  }

  function createRecorderCallbacks() {
    const openedFiles: string[] = [];
    const addedToChat: string[] = [];
    const onOpenFile = vi.fn((target: string) => {
      openedFiles.push(target);
    });
    const onAddToChat = vi.fn((target: string) => {
      addedToChat.push(target);
    });
    return { openedFiles, addedToChat, onOpenFile, onAddToChat };
  }

  function renderChangesSurfaceTree(input: {
    queryClient: QueryClient;
    cwd: string;
    onOpenFile: (target: string) => void;
    onAddToChat: (target: string) => void;
  }) {
    act(() =>
      root?.render(
        <TestProviders queryClient={input.queryClient}>
          <ChangesSurface
            workspace={TEST_WORKSPACE}
            cwd={input.cwd}
            presentation="tree"
            onOpenFile={input.onOpenFile}
            onAddToChat={input.onAddToChat}
          />
        </TestProviders>,
      ),
    );
  }

  it("translates file, folder, and drag targets for a monorepo subdirectory workspace", async () => {
    await page.viewport(1280, 800);
    const duplicateFileEntry = vi.fn(async () => ({ success: true }));
    seedWorktreeSession(duplicateFileEntry);

    const cwd = "/symlink/repo/packages/app";
    const repoRoot = "/real/repo";
    const insideFile: ParsedDiffFile = {
      ...SAMPLE_FILE,
      path: "packages/app/src/app.ts",
    };
    const outsideFile: ParsedDiffFile = {
      ...SAMPLE_FILE,
      path: "README.md",
    };
    const queryClient = seedSurfaceQueries({
      cwd,
      repoRoot,
      worktreeRelativeCwd: "packages/app",
      files: [insideFile, outsideFile],
    });
    const { openedFiles, addedToChat, onOpenFile, onAddToChat } = createRecorderCallbacks();

    renderChangesSurfaceTree({ queryClient, cwd, onOpenFile, onAddToChat });

    await expect
      .poll(() => container?.querySelector('[data-testid="diff-tree-file-0"]') !== null)
      .toBe(true);

    const insideRow = container!.querySelector('[data-testid="diff-tree-file-0"]')!;
    const outsideRow = container!.querySelector('[data-testid="diff-tree-file-1"]')!;
    const insideDragNode = insideRow.querySelector('[draggable="true"]')!;
    const outsideDragNode = outsideRow.querySelector('[draggable="true"]')!;

    expect(readDragPayload(insideDragNode)?.attachment.path).toBe("src/app.ts");
    expect(readDragPayload(outsideDragNode)?.attachment.path).toBe("/real/repo/README.md");

    await page.getByTestId("diff-tree-file-0-toggle").click({ button: "right" });
    await page.getByTestId("diff-tree-file-0-open-file").click();
    await page.getByTestId("diff-tree-file-0-toggle").click({ button: "right" });
    await page.getByTestId("diff-tree-file-0-add-to-chat").click();

    await page.getByTestId("diff-tree-file-1-toggle").click({ button: "right" });
    await page.getByTestId("diff-tree-file-1-open-file").click();
    await page.getByTestId("diff-tree-file-1-toggle").click({ button: "right" });
    await page.getByTestId("diff-tree-file-1-add-to-chat").click();

    await page.getByTestId("diff-folder-packages/app/src-toggle").click({ button: "right" });
    await page.getByTestId("diff-folder-packages/app/src-duplicate").click();

    expect(openedFiles).toEqual(["src/app.ts", "/real/repo/README.md"]);
    expect(addedToChat).toEqual(["src/app.ts", "/real/repo/README.md"]);
    expect(duplicateFileEntry).toHaveBeenCalledWith({
      cwd: "/real/repo",
      path: "packages/app/src",
    });
  });

  it("keeps relative file and drag targets when the repo root is opened through a symlink", async () => {
    await page.viewport(1280, 800);
    seedWorktreeSession(vi.fn(async () => ({ success: true })));

    const cwd = "/symlink/repo";
    const repoRoot = "/real/repo";
    const noteFile: ParsedDiffFile = {
      ...SAMPLE_FILE,
      path: "note.txt",
    };
    const queryClient = seedSurfaceQueries({
      cwd,
      repoRoot,
      worktreeRelativeCwd: "",
      files: [noteFile],
    });
    const { openedFiles, addedToChat, onOpenFile, onAddToChat } = createRecorderCallbacks();

    renderChangesSurfaceTree({ queryClient, cwd, onOpenFile, onAddToChat });

    await expect
      .poll(() => container?.querySelector('[data-testid="diff-tree-file-0"]') !== null)
      .toBe(true);

    const noteRow = container!.querySelector('[data-testid="diff-tree-file-0"]')!;
    const dragNode = noteRow.querySelector('[draggable="true"]')!;
    expect(readDragPayload(dragNode)?.attachment.path).toBe("note.txt");

    await page.getByTestId("diff-tree-file-0-toggle").click({ button: "right" });
    await page.getByTestId("diff-tree-file-0-open-file").click();
    await page.getByTestId("diff-tree-file-0-toggle").click({ button: "right" });
    await page.getByTestId("diff-tree-file-0-add-to-chat").click();

    expect(openedFiles).toEqual(["note.txt"]);
    expect(addedToChat).toEqual(["note.txt"]);
  });
});
