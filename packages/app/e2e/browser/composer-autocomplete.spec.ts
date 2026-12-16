import path from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import {
  attachFileFromMenu,
  composerLocator,
  expectComposerDraft,
  expectComposerVisible,
  fillComposerDraft,
} from "../support/helpers/composer";
import {
  openAgentRoute,
  seedMockAgentWorkspace,
  type MockAgentWorkspace,
} from "../support/helpers/mock-agent";
import { expectWorkspaceTabVisible } from "../support/helpers/archive-tab";
import { daemonWsRoutePattern } from "../support/helpers/daemon-port";
import { decodeWsTextFrame, parseWsJsonFrame } from "../support/helpers/ws-frames";
import { getServerId } from "../support/helpers/server-id";
import {
  switchWorkspaceViaSidebar,
  waitForSidebarHydration,
} from "../support/helpers/workspace-ui";
import {
  expectMobileAgentSidebarHidden,
  expectMobileAgentSidebarVisible,
  openMobileAgentSidebar,
} from "../support/helpers/sidebar";
import { swipeTouchHorizontal } from "../support/helpers/settings";
import {
  expectNewWorkspaceProjectSelected,
  openGlobalNewWorkspaceComposer,
  openStartingRefPicker,
  selectBranchInPicker,
  selectWorkspaceIsolation,
} from "../support/helpers/new-workspace";
import { gotoAppShell } from "../support/helpers/app";
import { seedAgentProfiles } from "../support/helpers/agent-profiles";
import {
  ensureExplorerSidebar,
  ensureWorkspaceAgentPaneVisible,
} from "../support/helpers/workspace-tabs";
import { seedWorkspace } from "../support/helpers/seed-client";

const TEST_COMMANDS = [
  {
    name: "tdd",
    description: "Write a red test, verify it fails for the right reason, implement to green",
    argumentHint: "",
  },
  {
    name: "help",
    description: "Show help for the current agent session and available slash commands",
    argumentHint: "",
  },
  {
    name: "hello",
    description: "Insert a friendly greeting prompt into the current composer",
    argumentHint: "",
  },
  {
    name: "heapdump",
    description: "Dump the JavaScript heap for local desktop debugging",
    argumentHint: "",
  },
  {
    name: "health",
    description: "Show runtime health checks and connection diagnostics",
    argumentHint: "",
  },
  {
    name: "history",
    description: "Summarize recent session history",
    argumentHint: "",
  },
  {
    name: "handoff",
    description: "Prepare a complete handoff note for another agent",
    argumentHint: "[agent]",
  },
  {
    name: "hover",
    description: "Audit hover behavior in desktop web surfaces",
    argumentHint: "",
  },
  {
    name: "harness",
    description: "Inspect the local test harness configuration",
    argumentHint: "",
  },
  {
    name: "hydrate",
    description: "Refresh persisted state used by the current workspace",
    argumentHint: "",
  },
  {
    name: "highlight",
    description: "Highlight important changes in the active diff",
    argumentHint: "",
  },
  {
    name: "home",
    description: "Navigate back to the workspace home surface",
    argumentHint: "",
  },
  {
    name: "host",
    description: "Inspect host connection metadata",
    argumentHint: "",
  },
] as const;

interface PopoverFrame {
  exists: boolean;
  top: number;
  bottom: number;
  height: number;
  opacity: number;
  display: string;
  visibility: string;
  timestamp: number;
}

interface PopoverFrameRecorderWindow extends Window {
  __composerAutocompleteFrames?: PopoverFrame[];
  __stopComposerAutocompleteFrameRecorder?: () => void;
}

interface ListCommandsReply {
  commands: readonly { name: string; description: string; argumentHint: string; kind?: string }[];
  error: string | null;
}

const TEST_COMMANDS_REPLY: ListCommandsReply = { commands: TEST_COMMANDS, error: null };

/**
 * Rewrites every `list_commands_response` with `reply()`. A reply that returns a promise holds
 * the response until it settles, standing in for a slow host.
 */
async function installListCommandsStub(
  page: Page,
  reply: () => ListCommandsReply | Promise<ListCommandsReply> = () => TEST_COMMANDS_REPLY,
  options?: {
    onClientMessage?: (message: string | Buffer, forward: () => void) => void;
  },
): Promise<void> {
  await page.routeWebSocket(daemonWsRoutePattern(), (ws) => {
    const server = ws.connectToServer();

    ws.onMessage((message) => {
      if (options?.onClientMessage) {
        options.onClientMessage(message, () => server.send(message));
        return;
      }
      server.send(message);
    });

    server.onMessage((message) => {
      const parsed = parseWsJsonFrame<{
        type?: string;
        message?: {
          type?: string;
          payload?: {
            commands?: unknown;
            error?: string | null;
          };
        };
      }>(message);
      const payload = parsed?.message?.payload;
      if (
        parsed?.type === "session" &&
        parsed.message?.type === "list_commands_response" &&
        payload
      ) {
        const send = (result: ListCommandsReply) => {
          payload.commands = result.commands;
          payload.error = result.error;
          ws.send(JSON.stringify(parsed));
        };
        const result = reply();
        if (result instanceof Promise) void result.then(send);
        else send(result);
        return;
      }

      ws.send(message);
    });
  });
}

async function holdWorkspaceCreateWithCommandsStub(page: Page): Promise<{ release: () => void }> {
  let release: (() => void) | null = null;
  await installListCommandsStub(page, undefined, {
    onClientMessage(message, forward) {
      const text = decodeWsTextFrame(message);
      if (text !== null && text.includes('"workspace.create.request"')) {
        release = forward;
        return;
      }
      forward();
    },
  });
  return {
    release: () => {
      release?.();
    },
  };
}

function createHeldReply(): {
  reply: () => Promise<ListCommandsReply>;
  release: () => void;
} {
  let release = () => {};
  const held = new Promise<ListCommandsReply>((resolve) => {
    release = () => resolve(TEST_COMMANDS_REPLY);
  });
  return { reply: () => held, release };
}

async function openAppWideNewWorkspace(page: Page): Promise<void> {
  await page.getByTestId("sidebar-global-new-workspace").first().click();
  await page.waitForURL((url) => url.pathname === "/new", { timeout: 30_000 });
}

async function openSettingsThenBackToWorkspace(page: Page): Promise<void> {
  await page.getByTestId("sidebar-settings").filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/settings\/general$/, { timeout: 30_000 });
  await page.getByTestId("settings-back-to-workspace").click();
  await page.waitForURL((url) => url.pathname.includes("/workspace/"), { timeout: 30_000 });
}

async function expectSingleCurrentWorkspaceDeckEntry(
  page: Page,
  input: { expectedDeckEntryCount: number; serverId: string; workspaceId: string },
): Promise<void> {
  const summary = await page
    .locator('[data-testid^="workspace-deck-entry-"]')
    .evaluateAll((elements, target) => {
      const currentTestId = `workspace-deck-entry-${target.serverId}:${target.workspaceId}`;
      const entries = elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          testId: element.getAttribute("data-testid"),
          hasLayout: rect.width > 0 && rect.height > 0,
        };
      });
      const currentEntries = entries.filter((entry) => entry.testId === currentTestId);
      return {
        totalDeckEntryCount: entries.length,
        currentWorkspaceEntryCount: currentEntries.length,
        visibleCurrentWorkspaceEntryCount: currentEntries.filter((entry) => entry.hasLayout).length,
        hiddenCurrentWorkspaceEntryCount: currentEntries.filter((entry) => !entry.hasLayout).length,
      };
    }, input);

  expect(summary).toEqual({
    totalDeckEntryCount: input.expectedDeckEntryCount,
    currentWorkspaceEntryCount: 1,
    visibleCurrentWorkspaceEntryCount: 1,
    hiddenCurrentWorkspaceEntryCount: 0,
  });
}

async function openReadyMockAgent(
  page: Page,
  options?: { expectWorkspaceTab?: boolean },
): Promise<{
  cleanup: () => Promise<void>;
}> {
  const session = await seedMockAgentWorkspace({
    repoPrefix: "autocomplete-popover-",
    title: "Autocomplete popover regression",
  });

  try {
    await openAgentRoute(page, session);
    if (options?.expectWorkspaceTab !== false) {
      await expectWorkspaceTabVisible(page, session.agentId);
    }
    await expectComposerVisible(page);
    return { cleanup: session.cleanup };
  } catch (error) {
    await session.cleanup();
    throw error;
  }
}

async function visiblePopoverBox(
  page: Page,
): Promise<{ top: number; bottom: number; height: number }> {
  const popover = page.getByTestId("composer-autocomplete-popover");
  await expect(popover).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(
      async () =>
        popover.evaluate((element) => {
          const style = window.getComputedStyle(element);
          return Number(style.opacity);
        }),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0.95);
  const box = await popover.boundingBox();
  if (!box) {
    throw new Error("Autocomplete popover did not produce a bounding box.");
  }
  return {
    top: box.y,
    bottom: box.y + box.height,
    height: box.height,
  };
}

async function startPopoverFrameRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as PopoverFrameRecorderWindow;
    win.__composerAutocompleteFrames = [];
    let active = true;

    const record = () => {
      if (!active) return;

      const element = document.querySelector('[data-testid="composer-autocomplete-popover"]');
      if (element instanceof HTMLElement) {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        win.__composerAutocompleteFrames?.push({
          exists: true,
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          opacity: Number(style.opacity),
          display: style.display,
          visibility: style.visibility,
          timestamp: performance.now(),
        });
      } else {
        win.__composerAutocompleteFrames?.push({
          exists: false,
          top: 0,
          bottom: 0,
          height: 0,
          opacity: 0,
          display: "none",
          visibility: "hidden",
          timestamp: performance.now(),
        });
      }

      window.requestAnimationFrame(record);
    };

    win.__stopComposerAutocompleteFrameRecorder = () => {
      active = false;
    };
    window.requestAnimationFrame(record);
  });
}

async function stopPopoverFrameRecorder(page: Page): Promise<PopoverFrame[]> {
  return page.evaluate(() => {
    const win = window as PopoverFrameRecorderWindow;
    win.__stopComposerAutocompleteFrameRecorder?.();
    return win.__composerAutocompleteFrames ?? [];
  });
}

function visiblePopoverFrames(frames: PopoverFrame[]): PopoverFrame[] {
  return frames.filter(
    (frame) =>
      frame.exists &&
      frame.height > 0 &&
      frame.opacity > 0.95 &&
      frame.display !== "none" &&
      frame.visibility !== "hidden",
  );
}

function formatFrame(frame: PopoverFrame | undefined): string {
  if (!frame) return "none";
  return JSON.stringify({
    top: Math.round(frame.top),
    bottom: Math.round(frame.bottom),
    height: Math.round(frame.height),
    opacity: frame.opacity,
  });
}

function expectPopoverFramesStable(frames: PopoverFrame[]): void {
  const visibleFrames = visiblePopoverFrames(frames);
  expect(visibleFrames.length).toBeGreaterThan(0);

  const finalFrame = visibleFrames[visibleFrames.length - 1];
  const jumpingFrame = visibleFrames.find(
    (frame) =>
      Math.abs(frame.top - finalFrame.top) > 4 ||
      Math.abs(frame.bottom - finalFrame.bottom) > 4 ||
      Math.abs(frame.height - finalFrame.height) > 4,
  );

  expect(
    jumpingFrame,
    `expected first visible popover paint to be stable; first=${formatFrame(
      visibleFrames[0],
    )} jumping=${formatFrame(jumpingFrame)} final=${formatFrame(finalFrame)}`,
  ).toBeUndefined();
}

function recordCommandRequestsByAgentId(page: Page): string[] {
  const requests: string[] = [];
  const record = ({ payload }: { payload: string | Buffer }) => {
    const text = decodeWsTextFrame(payload);
    if (text === null || !text.includes("list_commands_request")) return;
    if (!text.includes("draftConfig")) requests.push(text);
  };
  page.on("websocket", (socket) => socket.on("framesent", record));
  return requests;
}

function expectPopoverDoesNotDisappearAfterFirstVisible(frames: PopoverFrame[]): void {
  const firstVisibleIndex = frames.findIndex(
    (frame) =>
      frame.exists &&
      frame.height > 0 &&
      frame.opacity > 0.95 &&
      frame.display !== "none" &&
      frame.visibility !== "hidden",
  );
  expect(firstVisibleIndex).toBeGreaterThanOrEqual(0);

  const hiddenFrame = frames
    .slice(firstVisibleIndex)
    .find((frame) => !frame.exists || frame.opacity < 0.95);
  expect(
    hiddenFrame,
    `expected mounted popover to stay visible while filtering; hidden=${formatFrame(hiddenFrame)}`,
  ).toBeUndefined();
}

/**
 * What the `$` menu shows from top to bottom: each section header's text and each row's name.
 * Rows carry their name in the accessibility label.
 */
async function dollarMenuLayout(page: Page): Promise<string[]> {
  const popover = page.getByTestId("composer-autocomplete-popover");
  await expect(popover).toBeVisible({ timeout: 30_000 });
  return popover.evaluate((element) => {
    const items: Array<{ top: number; text: string }> = [];
    for (const node of element.querySelectorAll(
      '[aria-label], [data-testid="composer-autocomplete-section"]',
    )) {
      const label = node.getAttribute("aria-label");
      items.push({
        top: node.getBoundingClientRect().top,
        text: label === null ? (node.textContent ?? "") : label.split(",")[0],
      });
    }
    return items.toSorted((x, y) => x.top - y.top).map((item) => item.text);
  });
}

type Box = { x: number; width: number } | null;

/** The inner box ends at or before the outer box's right edge. */
function expectEndsInside(inner: Box, outer: Box): void {
  expect(inner).not.toBeNull();
  expect(outer).not.toBeNull();
  expect((inner?.x ?? 0) + (inner?.width ?? 0)).toBeLessThanOrEqual(
    (outer?.x ?? 0) + (outer?.width ?? 0),
  );
}

async function seedDollarMenuWorkspaces(): Promise<{
  alpha: MockAgentWorkspace;
  helperId: string;
  beta: MockAgentWorkspace;
  alphaName: string;
  betaName: string;
}> {
  const alpha = await seedMockAgentWorkspace({
    repoPrefix: "alpha-menu-",
    title: "Alpha current",
  });
  try {
    // A custom title makes the workspace's name differ from its branch, `main`.
    await alpha.client.setWorkspaceTitle(alpha.workspaceId, "Alpha work");
    const helper = await alpha.client.createAgent({
      provider: "mock",
      cwd: alpha.cwd,
      workspaceId: alpha.workspaceId,
      title: "Alpha helper",
      modeId: "load-test",
      model: "e2e-fast-stream",
    });
    const beta = await seedMockAgentWorkspace({ repoPrefix: "beta-menu-", title: "Beta worker" });
    // Beta's agent speaks last, so Beta is the project with the latest activity.
    await beta.client.sendAgentMessage(beta.agentId, "hello");
    await beta.client.waitForFinish(beta.agentId, 30_000);
    return {
      alpha,
      helperId: helper.id,
      beta,
      alphaName: path.basename(alpha.cwd),
      betaName: path.basename(beta.cwd),
    };
  } catch (error) {
    await alpha.cleanup();
    throw error;
  }
}

test.describe("Composer autocomplete", () => {
  test("inserts suggested commands from assistant messages without sending", async ({ page }) => {
    const requests = recordCommandRequestsByAgentId(page);
    const session = await seedMockAgentWorkspace({
      repoPrefix: "suggested-command-",
      title: "Suggested commands",
      initialPrompt: "Suggest `/mock` without running it",
      featureValues: { mockAssistantResponse: "Try `/mock` or [Run mock](/mock)." },
    });
    try {
      await openAgentRoute(page, session);
      const message = page.getByTestId("assistant-message").filter({ hasText: "Run mock" });
      await expect(message).toBeVisible();
      await expect(page.getByTestId("user-message").getByRole("link")).toHaveCount(0);
      await expect.poll(() => requests.length).toBe(1);
      await attachFileFromMenu(page, {
        name: "note.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("attachment"),
      });
      await expect(page.getByTestId("composer-file-attachment-pill")).toContainText("note.txt");
      await message.getByRole("link", { name: "/mock", exact: true }).click();
      await expect(composerLocator(page)).toHaveValue("/mock ");
      await expect(
        page.getByTestId("composer-autocomplete-popover").filter({ visible: true }),
      ).toHaveCount(0);
      await expect(composerLocator(page)).toBeFocused();
      await message.getByRole("link", { name: "Run mock" }).click();
      await expect(composerLocator(page)).toHaveValue("/mock /mock ");
      await expect(
        page.getByTestId("composer-autocomplete-popover").filter({ visible: true }),
      ).toHaveCount(0);
      await expect(composerLocator(page)).toBeFocused();
      await expect(page.getByTestId("composer-file-attachment-pill")).toContainText("note.txt");
      await composerLocator(page).fill("draft");
      await composerLocator(page).evaluate((element: HTMLTextAreaElement) =>
        element.setSelectionRange(0, 0),
      );
      await message.getByRole("link", { name: "/mock", exact: true }).click();
      await composerLocator(page).pressSequentially("argument");
      await expect(composerLocator(page)).toHaveValue("draft /mock argument");
      await composerLocator(page).fill("/");
      await expect(
        page.getByTestId("composer-autocomplete-popover").filter({ visible: true }),
      ).toContainText("mock");
      expect(requests).toHaveLength(1);
    } finally {
      await session.cleanup();
    }
  });

  test("draws a file and a skill picked mid-message as pills in the sent message", async ({
    page,
  }) => {
    await installListCommandsStub(page, () => ({
      commands: [
        { name: "review", description: "Review changes", argumentHint: "", kind: "skill" },
        { name: "status", description: "Show status", argumentHint: "", kind: "command" },
      ],
      error: null,
    }));
    const agent = await openReadyMockAgent(page);
    try {
      const input = composerLocator(page);
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(input).toBeEditable({ timeout: 30_000 });
      await fillComposerDraft(page, "read @README");
      await expect(popover.getByText("README.md", { exact: true })).toBeVisible();
      await input.press("Enter");
      await input.pressSequentially("then /rev");
      await expect(popover.getByText("review", { exact: true }).first()).toBeVisible();
      await input.press("Enter");
      await expectComposerDraft(page, "read README.md then review ");
      await input.press("Enter");
      await expectComposerDraft(page, "");

      const message = page.getByTestId("user-message").last();
      await expect(message.getByTestId("composer-badge-file")).toContainText("README.md");
      await expect(message.getByTestId("composer-badge-skill")).toContainText("review");

      await page.setViewportSize({ width: 390, height: 844 });
      await expect(message.getByTestId("composer-badge-file")).toBeVisible();
      await expect(message.getByTestId("composer-badge-skill")).toBeVisible();

      await page.setViewportSize({ width: 1280, height: 800 });
      await fillComposerDraft(page, "GET /status returned 500, see `/review`");
      await input.press("Enter");
      await expectComposerDraft(page, "");
      const typed = page.getByTestId("user-message").last();
      await expect(typed).toContainText("GET /status returned 500, see `/review`");
      await expect(typed.getByTestId("composer-badge-skill")).toHaveCount(0);
      await expect(typed.getByTestId("composer-badge-command")).toHaveCount(0);
    } finally {
      await agent.cleanup();
    }
  });

  test("groups the $ menu into Agents, Workspaces and Projects, latest activity first", async ({
    page,
  }) => {
    const { alpha, helperId, beta, alphaName, betaName } = await seedDollarMenuWorkspaces();
    try {
      await openAgentRoute(page, alpha);
      await expectComposerVisible(page);
      await fillComposerDraft(page, "$");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("Agents", { exact: true })).toBeVisible({ timeout: 30_000 });

      // Top to bottom: the nearest group is last, and its best row sits against the composer.
      expect(await dollarMenuLayout(page)).toEqual([
        "Projects",
        alphaName,
        betaName,
        "Agents",
        "Alpha helper",
        "Beta worker",
      ]);
      // An agent row leads with its project's initial, not the provider mark.
      await expect(popover.locator('[aria-label^="Alpha helper,"]')).toHaveText(/^AAlpha helper/);
      await expect(popover.locator('[aria-label^="Beta worker,"]')).toHaveText(/^BBeta worker/);
      // The branch shows when the workspace's name hides it, and never twice.
      await expect(popover.locator('[aria-label^="Alpha helper,"]')).toHaveAttribute(
        "aria-label",
        `Alpha helper, Alpha work · main · ${alphaName}`,
      );
      await expect(popover.locator('[aria-label^="Beta worker,"]')).toHaveAttribute(
        "aria-label",
        `Beta worker, main · ${betaName}`,
      );
      // The section header says what a row is; each row ends in when it was last active.
      await expect(popover.getByText("Project", { exact: true })).toHaveCount(0);
      await expect(popover.getByText("Agent", { exact: true })).toHaveCount(0);
      await expect(popover.locator('[aria-label^="Alpha helper,"]')).toHaveText(/(now|\d+[smhd])$/);

      // Rows hold still while the menu is open, even when another agent becomes the most recent.
      const openLayout = await dollarMenuLayout(page);
      await alpha.client.sendAgentMessage(helperId, "hello");
      await alpha.client.waitForFinish(helperId, 30_000);
      await page.waitForTimeout(1_000);
      expect(await dollarMenuLayout(page)).toEqual(openLayout);
      await fillComposerDraft(page, "");
      await expect(popover).toHaveCount(0);
      await fillComposerDraft(page, "$");
      await expect(popover.getByText("Agents", { exact: true })).toBeVisible({ timeout: 30_000 });
      expect(await dollarMenuLayout(page)).toEqual([
        "Projects",
        betaName,
        alphaName,
        "Agents",
        "Beta worker",
        "Alpha helper",
      ]);

      await fillComposerDraft(page, "$alpha");
      await expect(popover.getByText("Alpha helper", { exact: true })).toBeVisible();
      expect(await dollarMenuLayout(page)).toEqual([
        "Projects",
        alphaName,
        "Workspaces",
        "Alpha work",
        "Agents",
        "Alpha helper",
      ]);

      await fillComposerDraft(page, `$${alphaName.toLowerCase()}/`);
      await expect(popover.getByText("Workspaces", { exact: true })).toBeVisible();
      expect(await dollarMenuLayout(page)).toEqual([
        "Projects",
        alphaName,
        "Workspaces",
        "Alpha work",
      ]);

      await page.setViewportSize({ width: 390, height: 844 });
      await fillComposerDraft(page, "$");
      await expect(popover.getByText("Agents", { exact: true })).toBeVisible({ timeout: 30_000 });
      await fillComposerDraft(page, "$alpha");
      await expect(popover.getByText("Beta worker", { exact: true })).toHaveCount(0);
    } finally {
      await beta.cleanup();
      await alpha.cleanup();
    }
  });

  for (const width of [1400, 390]) {
    test(`adds a project's and a workspace's pill to the chat on screen from the sidebar at ${width}px`, async ({
      page,
    }) => {
      const { alpha, beta, betaName } = await seedDollarMenuWorkspaces();
      try {
        await page.setViewportSize({ width, height: 844 });
        await openAgentRoute(page, alpha);
        await expectComposerVisible(page);
        await fillComposerDraft(page, "Compare");
        const compact = width < 600;
        const projectRow = page
          .locator('[data-testid^="sidebar-project-row-"]')
          .filter({ hasText: betaName });
        const workspaceRow = page.getByTestId(
          `sidebar-workspace-row-${getServerId()}:${beta.workspaceId}`,
        );

        if (compact) {
          await openMobileAgentSidebar(page);
          await expectMobileAgentSidebarVisible(page);
          const viewKey = (await projectRow.getAttribute("data-testid"))!.replace(
            "sidebar-project-row-",
            "",
          );
          await projectRow.hover();
          await page.getByTestId(`sidebar-project-kebab-${viewKey}`).click();
        } else {
          await projectRow.click({ button: "right" });
        }
        await page.locator('[data-testid^="sidebar-project-menu-add-to-chat-"]').click();
        await expect(page.getByTestId("composer-badge-project")).toContainText(betaName);
        if (compact) await expectMobileAgentSidebarHidden(page);
        else await expect(composerLocator(page)).toBeFocused();
        await page.screenshot({
          path: `/tmp/sidebar-add-to-chat/project-add-to-chat-${width}.png`,
        });

        if (compact) {
          await openMobileAgentSidebar(page);
          await expectMobileAgentSidebarVisible(page);
          await workspaceRow.hover();
          await workspaceRow
            .getByTestId(`sidebar-workspace-kebab-${getServerId()}:${beta.workspaceId}`)
            .click();
        } else {
          await workspaceRow.click({ button: "right" });
        }
        await page
          .getByTestId(`sidebar-workspace-menu-add-to-chat-${getServerId()}:${beta.workspaceId}`)
          .click();
        await expect(page.getByTestId("composer-badge-workspace")).toBeVisible();
        if (compact) await expectMobileAgentSidebarHidden(page);
        await expect(page.getByTestId("composer-badge-project")).toContainText(betaName);
        await page.screenshot({
          path: `/tmp/sidebar-add-to-chat/workspace-add-to-chat-${width}.png`,
        });
      } finally {
        await beta.cleanup();
        await alpha.cleanup();
      }
    });
  }

  test("adds another agent's pill to the chat from its tab menu, never to its own chat", async ({
    page,
  }) => {
    const { alpha, helperId, beta } = await seedDollarMenuWorkspaces();
    try {
      await openAgentRoute(page, { workspaceId: alpha.workspaceId, agentId: helperId });
      await expectComposerVisible(page);
      await openAgentRoute(page, alpha);
      await expectComposerVisible(page);

      await page.getByTestId(`workspace-tab-agent_${alpha.agentId}`).first().click({
        button: "right",
      });
      await expect(
        page.getByTestId(`workspace-tab-context-agent_${alpha.agentId}-copy-agent-id`),
      ).toBeVisible();
      await expect(
        page.getByTestId(`workspace-tab-context-agent_${alpha.agentId}-add-to-chat`),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");

      await page.getByTestId(`workspace-tab-agent_${helperId}`).first().click({ button: "right" });
      await page.getByTestId(`workspace-tab-context-agent_${helperId}-add-to-chat`).click();
      await expect(page.getByTestId("composer-badge-agent")).toContainText("Alpha helper");
      await expect(composerLocator(page)).toBeFocused();
      await page.screenshot({ path: "/tmp/sidebar-add-to-chat/agent-tab-add-to-chat.png" });
    } finally {
      await beta.cleanup();
      await alpha.cleanup();
    }
  });

  test("continues a $ search across spaces and lets go of it once nothing matches", async ({
    page,
  }) => {
    await installListCommandsStub(page, () => ({
      commands: [
        { name: "review", description: "Review changes", argumentHint: "", kind: "skill" },
      ],
      error: null,
    }));
    const { alpha, beta } = await seedDollarMenuWorkspaces();
    try {
      await openAgentRoute(page, alpha);
      await expectComposerVisible(page);
      const input = composerLocator(page);
      const popover = page.getByTestId("composer-autocomplete-popover");

      await fillComposerDraft(page, "$Alpha hel");
      await expect(popover.getByText("Alpha helper", { exact: true })).toBeVisible({
        timeout: 30_000,
      });
      expect(await dollarMenuLayout(page)).toEqual(["Agents", "Alpha helper"]);
      await input.press("Enter");
      await expect(page.getByTestId("composer-badge-agent")).toContainText("Alpha helper");
      await expect(popover).toHaveCount(0);

      // Nothing matches the whole query: the text is plain again, and the next trigger opens.
      await fillComposerDraft(page, "$alpha zzz");
      await page.waitForTimeout(500);
      await expect(popover).toHaveCount(0);
      await input.press("Enter");
      await expectComposerDraft(page, "");

      await fillComposerDraft(page, "$alpha zzz");
      await page.waitForTimeout(500);
      await input.pressSequentially(" /");
      await expect(popover.getByText("review", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
    } finally {
      await beta.cleanup();
      await alpha.cleanup();
    }
  });

  test("pins the section of the visible $ rows when the list overflows", async ({ page }) => {
    const { alpha, beta } = await seedDollarMenuWorkspaces();
    try {
      for (let index = 1; index <= 8; index += 1) {
        await alpha.client.createAgent({
          provider: "mock",
          cwd: alpha.cwd,
          workspaceId: alpha.workspaceId,
          title: `Overflow agent ${index}`,
          modeId: "load-test",
          model: "e2e-fast-stream",
        });
      }
      await openAgentRoute(page, alpha);
      await expectComposerVisible(page);
      const popover = page.getByTestId("composer-autocomplete-popover");
      const pinned = page.getByTestId("composer-autocomplete-pinned-section");

      await fillComposerDraft(page, "$");
      await expect(popover.getByText("Overflow agent 8", { exact: true })).toBeVisible({
        timeout: 30_000,
      });
      // Only agent rows fit: the line says so and names what else the menu holds.
      await expect(pinned).toHaveText("Agents · Projects");

      await page.setViewportSize({ width: 390, height: 844 });
      await fillComposerDraft(page, "");
      await fillComposerDraft(page, "$");
      await expect(pinned).toHaveText("Agents · Projects");
    } finally {
      await beta.cleanup();
      await alpha.cleanup();
    }
  });

  test("draws profile, model and agent picked from the $ menu as pills in the sent message", async ({
    page,
  }) => {
    const profiles = await seedAgentProfiles([
      {
        id: "agent_profile_e2e_sent_pills",
        name: "Reviewer profile",
        provider: "mock",
        model: "one-minute-stream",
        icon: "rocket",
        color: "violet",
      },
    ]);
    const session = await seedMockAgentWorkspace({
      repoPrefix: "dollar-sent-",
      title: "Current agent",
    });
    try {
      await session.client.createAgent({
        provider: "mock",
        cwd: session.cwd,
        workspaceId: session.workspaceId,
        title: "Stream helper",
        modeId: "load-test",
        model: "e2e-fast-stream",
      });
      await openAgentRoute(page, session);
      await expectComposerVisible(page);
      const input = composerLocator(page);
      const popover = page.getByTestId("composer-autocomplete-popover");

      await input.pressSequentially("ask $reviewer");
      await expect(popover.getByText("Reviewer profile", { exact: true })).toBeVisible({
        timeout: 30_000,
      });
      await input.press("Enter");
      await input.pressSequentially("then $ten second");
      await expect(popover.getByText("Ten second stream", { exact: true })).toBeVisible();
      await input.press("Enter");
      await input.pressSequentially("and $stream help");
      await expect(popover.getByText("Stream helper", { exact: true })).toBeVisible();
      await input.press("Enter");
      await expect(page.getByTestId("composer-badge-profile").first()).toBeVisible();
      await expect(page.getByTestId("composer-badge-model").first()).toBeVisible();
      await expect(page.getByTestId("composer-badge-agent").first()).toBeVisible();
      const composerProfileIcon = await page
        .getByTestId("composer-badge-profile")
        .first()
        .locator("svg")
        .first()
        .evaluate((svg) => svg.outerHTML);
      await input.press("Enter");
      await expectComposerDraft(page, "");

      const message = page.getByTestId("user-message").last();
      await expect(message.getByTestId("composer-badge-profile")).toContainText("Reviewer profile");
      await expect(message.getByTestId("composer-badge-model")).toContainText("Ten second stream");
      await expect(message.getByTestId("composer-badge-agent")).toContainText("Stream helper");
      await expect(message).not.toContainText("[[");
      // The sent profile pill draws the icon the composer's pill drew.
      const sentProfileIcon = await message
        .getByTestId("composer-badge-profile")
        .locator("svg")
        .first()
        .evaluate((svg) => svg.outerHTML);
      expect(sentProfileIcon).toBe(composerProfileIcon);
    } finally {
      await session.cleanup();
      await profiles.restore();
    }
  });

  test("keeps a long $ row and a long sent pill inside their bounds", async ({ page }) => {
    const longTitle =
      "An agent title that runs to eighty characters, long enough to need an ellipsis";
    const longProfile = "A profile name that is long enough to make its pill cap the label width";
    const profiles = await seedAgentProfiles([
      {
        id: "agent_profile_e2e_long_pill",
        name: longProfile,
        provider: "mock",
        model: "one-minute-stream",
      },
    ]);
    const session = await seedMockAgentWorkspace({ repoPrefix: "dollar-long-", title: "Current" });
    try {
      await session.client.createAgent({
        provider: "mock",
        cwd: session.cwd,
        workspaceId: session.workspaceId,
        title: longTitle,
        modeId: "load-test",
        model: "e2e-fast-stream",
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await openAgentRoute(page, session);
      await expectComposerVisible(page);
      const input = composerLocator(page);
      const popover = page.getByTestId("composer-autocomplete-popover");

      await fillComposerDraft(page, "$");
      const row = popover.locator(`[aria-label^="${longTitle},"]`);
      await expect(row).toBeVisible({ timeout: 30_000 });
      // One line, with the time whole at the right edge, inside the popover.
      expect((await row.boundingBox())?.height).toBeLessThan(40);
      expectEndsInside(await row.boundingBox(), await popover.boundingBox());
      await expect(row.getByText("now", { exact: true })).toBeVisible();

      await fillComposerDraft(page, "");
      await input.pressSequentially("$a profile name that");
      await expect(popover.getByText(longProfile, { exact: true })).toBeVisible();
      await input.press("Enter");
      // Enter sends on a wide screen; at phone width it breaks the line.
      await page.setViewportSize({ width: 1280, height: 720 });
      await input.pressSequentially(
        " Pneumonoultramicroscopicsilicovolcanoconiosis and then Floccinaucinihilipilification",
      );
      await input.press("Enter");
      await expectComposerDraft(page, "");

      await page.setViewportSize({ width: 390, height: 844 });
      const message = page.getByTestId("user-message").last();
      const pill = message.getByTestId("composer-badge-profile");
      await expect(pill).toBeVisible();
      const bubble = await message.boundingBox();
      const pillBox = await pill.boundingBox();
      expectEndsInside(pillBox, bubble);
      // The pill caps its label: it stays narrower than the bubble, and the long words wrap below.
      expect(pillBox?.width ?? Infinity).toBeLessThan((bubble?.width ?? 0) - 8);
    } finally {
      await session.cleanup();
      await profiles.restore();
    }
  });

  test("lists profiles and models in the $ menu, and # opens nothing", async ({ page }) => {
    const profiles = await seedAgentProfiles([
      {
        id: "agent_profile_e2e_dollar_menu",
        name: "Reviewer profile",
        provider: "mock",
        model: "one-minute-stream",
      },
    ]);
    const session = await seedMockAgentWorkspace({
      repoPrefix: "dollar-models-",
      title: "Current agent",
    });
    try {
      await session.client.createAgent({
        provider: "mock",
        cwd: session.cwd,
        workspaceId: session.workspaceId,
        title: "Stream helper",
        modeId: "load-test",
        model: "e2e-fast-stream",
      });
      await openAgentRoute(page, session);
      await expectComposerVisible(page);
      const popover = page.getByTestId("composer-autocomplete-popover");

      await fillComposerDraft(page, "$");
      await expect(popover.getByText("Profiles", { exact: true })).toBeVisible({ timeout: 30_000 });
      expect(await dollarMenuLayout(page)).toContain("Reviewer profile");
      // Models are dozens: they list once something is typed.
      await expect(popover.getByText("Models", { exact: true })).toHaveCount(0);

      await fillComposerDraft(page, "$stream");
      await expect(popover.getByText("Models", { exact: true })).toBeVisible({ timeout: 30_000 });
      const layout = await dollarMenuLayout(page);
      expect(layout).toContain("Agents");
      expect(layout).toContain("Stream helper");
      expect(layout).toContain("One minute stream");
      // The models' header is scrolled out above the four visible rows: the pinned line names it, and what lies beyond.
      await expect(page.getByTestId("composer-autocomplete-pinned-section")).toHaveText(
        "Models · Agents",
      );

      await popover.locator('[aria-label^="One minute stream,"]').click();
      await expect(page.getByTestId("composer-badge-model")).toContainText("One minute stream");

      await fillComposerDraft(page, "#stream");
      await page.waitForTimeout(500);
      await expect(popover).toHaveCount(0);
    } finally {
      await session.cleanup();
      await profiles.restore();
    }
  });

  test("shows autocomplete after closing the New Workspace branch picker and hides it while submitting", async ({
    page,
  }) => {
    const heldCreate = await holdWorkspaceCreateWithCommandsStub(page);

    const seeded = await seedWorkspace({ repoPrefix: "autocomplete-branch-picker-" });
    try {
      await gotoAppShell(page);
      await waitForSidebarHydration(page);
      await openGlobalNewWorkspaceComposer(page);

      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await selectWorkspaceIsolation(page, "worktree");
      await expect(page.getByTestId("new-workspace-ref-picker-trigger")).toBeVisible({
        timeout: 30_000,
      });

      await openStartingRefPicker(page);
      await selectBranchInPicker(page, "main");
      await expect(input).toBeFocused();

      await page.keyboard.type("/h");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });

      // Submitting while locked hides the autocomplete popover instead of leaving it over loading.
      await page.getByTestId("workspace-create-submit").click();
      await expect(input).not.toBeEditable({ timeout: 10_000 });
      await expect(popover).toHaveCount(0);
    } finally {
      heldCreate.release();
      await seeded.cleanup();
    }
  });

  test("keeps New workspace off the running-agent command list before a project is chosen", async ({
    page,
  }) => {
    const commandRequestsByAgentId = recordCommandRequestsByAgentId(page);

    await page.goto("/new");
    await expectNewWorkspaceProjectSelected(page, "Choose project");
    await composerLocator(page).fill("/");

    const popover = page
      .getByTestId("composer-autocomplete-popover")
      .filter({ visible: true })
      .first();
    await expect(popover).toContainText("Choose a project to see commands", { timeout: 30_000 });
    await expect(popover).not.toContainText("/clear");
    await expect(popover).not.toContainText("/exit");
    expect(commandRequestsByAgentId).toEqual([]);
  });

  test("stays visible after returning from app-wide routes", async ({ page }) => {
    await installListCommandsStub(page);
    const serverId = getServerId();
    const sessions: MockAgentWorkspace[] = [];

    try {
      sessions.push(
        await seedMockAgentWorkspace({
          repoPrefix: "autocomplete-new-route-a-",
          title: "Autocomplete new route A",
        }),
      );
      sessions.push(
        await seedMockAgentWorkspace({
          repoPrefix: "autocomplete-new-route-b-",
          title: "Autocomplete new route B",
        }),
      );
      sessions.push(
        await seedMockAgentWorkspace({
          repoPrefix: "autocomplete-new-route-c-",
          title: "Autocomplete new route C",
        }),
      );

      const [first, second, third] = sessions;

      await openAgentRoute(page, first);
      await expectComposerVisible(page, { timeout: 30_000 });

      await openAppWideNewWorkspace(page);
      await switchWorkspaceViaSidebar({ page, serverId, workspaceId: second.workspaceId });
      await expectComposerVisible(page, { timeout: 30_000 });
      await expectSingleCurrentWorkspaceDeckEntry(page, {
        expectedDeckEntryCount: 2,
        serverId,
        workspaceId: second.workspaceId,
      });

      await openSettingsThenBackToWorkspace(page);
      await expectComposerVisible(page, { timeout: 30_000 });
      await expectSingleCurrentWorkspaceDeckEntry(page, {
        expectedDeckEntryCount: 2,
        serverId,
        workspaceId: second.workspaceId,
      });

      await page.getByTestId("sidebar-schedules").click();
      await expect(page).toHaveURL(/\/schedules$/, { timeout: 30_000 });
      await switchWorkspaceViaSidebar({ page, serverId, workspaceId: third.workspaceId });
      await expectComposerVisible(page, { timeout: 30_000 });
      await expectSingleCurrentWorkspaceDeckEntry(page, {
        expectedDeckEntryCount: sessions.length,
        serverId,
        workspaceId: third.workspaceId,
      });

      await openAppWideNewWorkspace(page);
      await switchWorkspaceViaSidebar({ page, serverId, workspaceId: first.workspaceId });
      await expectComposerVisible(page, { timeout: 30_000 });
      await expectSingleCurrentWorkspaceDeckEntry(page, {
        expectedDeckEntryCount: sessions.length,
        serverId,
        workspaceId: first.workspaceId,
      });

      await composerLocator(page).fill("/");
      const popover = page
        .getByTestId("composer-autocomplete-popover")
        .filter({ hasText: "/help", visible: true })
        .first();
      await expect(popover).toBeInViewport({ timeout: 30_000 });
    } finally {
      await Promise.allSettled(sessions.map((session) => session.cleanup()));
    }
  });

  test("does not flash at the wrong position on the first slash command paint", async ({
    page,
  }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await input.click();

      await startPopoverFrameRecorder(page);
      await page.keyboard.type("/");
      await expect(page.getByText("/help", { exact: true })).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(250);
      const frames = await stopPopoverFrameRecorder(page);

      expectPopoverFramesStable(frames);
    } finally {
      await agent.cleanup();
    }
  });

  test("does not jump when deleting a slash command search", async ({ page }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });

      // `/hea` lists two commands and `/he` enough to reach the height cap, so the list grows.
      await input.fill("/hea");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("/heapdump", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      const beforeDelete = await visiblePopoverBox(page);

      await input.press("Backspace");
      await expect(input).toHaveValue("/he");
      await expect(popover.getByText("/hello", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      const afterDelete = await visiblePopoverBox(page);

      expect(Math.abs(afterDelete.bottom - beforeDelete.bottom)).toBeLessThanOrEqual(4);
      expect(afterDelete.height).toBeGreaterThan(beforeDelete.height);
    } finally {
      await agent.cleanup();
    }
  });

  test("shrinks to filtered slash command results without moving the bottom edge", async ({
    page,
  }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });

      await input.fill("/");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      const allCommands = await visiblePopoverBox(page);

      await input.fill("/tdd");
      await expect(popover.getByText("/tdd", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      const oneCommand = await visiblePopoverBox(page);

      expect(Math.abs(oneCommand.bottom - allCommands.bottom)).toBeLessThanOrEqual(4);
      expect(oneCommand.height).toBeLessThan(allCommands.height - 40);
    } finally {
      await agent.cleanup();
    }
  });

  test("stays visible while filtering slash command results", async ({ page }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });

      await input.fill("/");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });

      await startPopoverFrameRecorder(page);
      await page.keyboard.type("tdd", { delay: 40 });
      await expect(popover.getByText("/tdd", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      await page.waitForTimeout(250);
      const frames = await stopPopoverFrameRecorder(page);

      expectPopoverDoesNotDisappearAfterFirstVisible(frames);
    } finally {
      await agent.cleanup();
    }
  });

  test("uses the live cursor when accepting a slash command", async ({ page }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await input.fill("/tdd");
      await expect(
        page
          .getByTestId("composer-autocomplete-popover")
          .getByText("/tdd", { exact: true })
          .first(),
      ).toBeVisible({ timeout: 30_000 });

      await input.evaluate((element) => {
        if (!(element instanceof HTMLTextAreaElement)) {
          throw new Error("Composer input is not a textarea");
        }
        element.setSelectionRange(0, 0);
        element.dispatchEvent(new Event("select", { bubbles: true }));
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            bubbles: true,
            cancelable: true,
          }),
        );
      });

      await expect(input).toHaveValue("/tdd");
      const selectionStart = await input.evaluate(
        (element) => (element as HTMLTextAreaElement).selectionStart,
      );
      expect(selectionStart).toBe(0);
    } finally {
      await agent.cleanup();
    }
  });

  test("lists the most picked slash command nearest the composer", async ({ page }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      await expectComposerVisible(page);
      const popover = page.getByTestId("composer-autocomplete-popover");
      for (let pick = 0; pick < 2; pick += 1) {
        await fillComposerDraft(page, "/history");
        await popover.getByText("/history", { exact: true }).first().click();
        await fillComposerDraft(page, "");
        await expect(popover).toHaveCount(0);
      }

      await fillComposerDraft(page, "/");
      await expect(popover.getByText("/history", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      const layout = await dollarMenuLayout(page);
      expect(layout.at(-1)).toBe("/history");

      await page.setViewportSize({ width: 390, height: 844 });
      await fillComposerDraft(page, "");
      await fillComposerDraft(page, "/");
      await expect(popover.getByText("/history", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      expect((await dollarMenuLayout(page)).at(-1)).toBe("/history");
    } finally {
      await agent.cleanup();
    }
  });

  test("uses the live input when clicking a slash command", async ({ page }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await input.fill("/td");
      const option = page
        .getByTestId("composer-autocomplete-popover")
        .getByText("/tdd", { exact: true })
        .first();
      await expect(option).toBeVisible({ timeout: 30_000 });

      await option.evaluate((element) => {
        const textarea = document.querySelector('textarea[aria-label="Message agent..."]');
        if (!(textarea instanceof HTMLTextAreaElement)) {
          throw new Error("Composer input is not a textarea");
        }
        const valueSetter = Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        )?.set;
        if (!valueSetter) throw new Error("Textarea value setter is unavailable");
        valueSetter.call(textarea, "/tdd suffix");
        textarea.setSelectionRange(4, 4);
        textarea.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            data: "d suffix",
            inputType: "insertText",
          }),
        );
        (element as HTMLElement).click();
      });

      await expect(input).toHaveValue("/tdd suffix");
    } finally {
      await agent.cleanup();
    }
  });

  test("stays anchored to the composer when the desktop sidebar is open", async ({ page }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      await expect(page.getByTestId("sidebar-search")).toBeVisible({ timeout: 30_000 });
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });

      await input.fill("/");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });

      const composerBox = await page.getByTestId("message-input-root").boundingBox();
      const popoverBox = await popover.boundingBox();
      expect(composerBox).not.toBeNull();
      expect(popoverBox).not.toBeNull();

      expect(Math.abs(popoverBox!.x - composerBox!.x)).toBeLessThanOrEqual(4);
      expect(Math.abs(popoverBox!.width - composerBox!.width)).toBeLessThanOrEqual(4);
    } finally {
      await agent.cleanup();
    }
  });

  test("follows the composer when Explorer closes in a wide window", async ({ page }) => {
    await page.setViewportSize({ width: 1928, height: 1044 });
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      await ensureExplorerSidebar(page);
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await input.fill("/");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });

      const composer = page.getByTestId("message-input-root");
      const composerBefore = await composer.boundingBox();

      await ensureWorkspaceAgentPaneVisible(page);

      await expect
        .poll(async () => (await composer.boundingBox())?.x, { timeout: 10_000 })
        .not.toBe(composerBefore!.x);
      // Give the Explorer animation time to settle before comparing positions.
      await expect
        .poll(
          async () => {
            const composerBox = await composer.boundingBox();
            const popoverBox = await popover.boundingBox();
            return Math.abs(popoverBox!.x - composerBox!.x);
          },
          { timeout: 5_000 },
        )
        .toBeLessThanOrEqual(4);
    } finally {
      await agent.cleanup();
    }
  });

  test("forgets an arrow-key choice once the search changes", async ({ page }) => {
    await installListCommandsStub(page);
    const session = await seedMockAgentWorkspace({
      repoPrefix: "autocomplete-stale-choice-",
      title: "Autocomplete stale choice",
    });

    try {
      await openAgentRoute(page, session);
      await expectWorkspaceTabVisible(page, session.agentId);
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await input.fill("/");
      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByText("/tdd", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });

      // Down wraps from the default bottom row to the top: /clear, then /exit.
      await input.press("ArrowDown");
      await input.press("ArrowDown");
      await input.press("h");
      // On web the search reads the cursor after paint, so the input's value runs ahead of
      // the list. Wait on the list itself. The list mounts only the rows near its scroll
      // position, so one missing row proves nothing: right after the arrows wrap to the top,
      // /tdd at the bottom is unmounted while the search is still "". With the search at "",
      // the list always mounts the bottom row (/tdd) or the chosen one (/exit); only the
      // search "h" leaves both out. Check them in one query so no frame falls between them.
      await expect(
        popover.filter({
          has: page.getByText("/help", { exact: true }),
          hasNot: page.getByText(/^\/(tdd|exit)$/),
        }),
      ).toBeVisible();
      await input.press("Backspace");
      await expect(input).toHaveValue("/");
      // /tdd is back only once the search is "" again.
      await expect(popover.getByText("/tdd", { exact: true }).first()).toBeVisible();
      await input.press("Enter");

      await expect(input).toHaveValue("/tdd ");
      await expectWorkspaceTabVisible(page, session.agentId);
    } finally {
      await session.cleanup();
    }
  });

  test("shows loading inside the popover until a slow host answers", async ({ page }) => {
    const host = createHeldReply();
    await installListCommandsStub(page, host.reply);
    const agent = await openReadyMockAgent(page);

    try {
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await input.fill("/");

      const popover = page.getByTestId("composer-autocomplete-popover");
      await expect(popover.getByTestId("composer-autocomplete-loading")).toBeVisible({
        timeout: 30_000,
      });
      const loading = await visiblePopoverBox(page);

      host.release();
      await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(popover.getByTestId("composer-autocomplete-loading")).toHaveCount(0);
      const results = await visiblePopoverBox(page);

      expect(Math.abs(results.bottom - loading.bottom)).toBeLessThanOrEqual(4);
    } finally {
      await agent.cleanup();
    }
  });

  test("shows why commands failed, keeps Enter from choosing a hidden command, and retries", async ({
    page,
  }) => {
    let reply: () => ListCommandsReply | Promise<ListCommandsReply> = () => ({
      commands: [],
      error: "Timed out waiting for the agent session",
    });
    await installListCommandsStub(page, () => reply());
    const session = await seedMockAgentWorkspace({
      repoPrefix: "autocomplete-failing-host-",
      title: "Autocomplete failing host",
    });

    try {
      await openAgentRoute(page, session);
      await expectWorkspaceTabVisible(page, session.agentId);
      const input = composerLocator(page);
      await expect(input).toBeEditable({ timeout: 30_000 });
      await input.fill("/");

      const popover = page.getByTestId("composer-autocomplete-popover");
      const errorRow = popover.getByTestId("composer-autocomplete-error");
      await expect(errorRow).toContainText("Timed out waiting for the agent session", {
        timeout: 30_000,
      });

      await input.press("Enter");
      await page.waitForTimeout(500);
      await expectWorkspaceTabVisible(page, session.agentId);

      await input.fill("/");
      await expect(errorRow).toBeVisible({ timeout: 30_000 });

      const host = createHeldReply();
      reply = host.reply;
      await errorRow.getByRole("button", { name: "Retry" }).click();
      await expect(popover.getByTestId("composer-autocomplete-loading")).toBeVisible();

      host.release();
      await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
    } finally {
      await session.cleanup();
    }
  });

  test.describe("compact sidebar layering", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("keeps the mobile agent sidebar above autocomplete", async ({ page }) => {
      await installListCommandsStub(page);
      const agent = await openReadyMockAgent(page, { expectWorkspaceTab: false });

      try {
        const input = composerLocator(page);
        await expect(input).toBeEditable({ timeout: 30_000 });

        await input.fill("/");
        const popover = page.getByTestId("composer-autocomplete-popover");
        await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible({
          timeout: 30_000,
        });

        // The sidebar covers the composer, so the composer gives up its popover while the
        // sidebar is open and brings it back once the sidebar closes.
        await openMobileAgentSidebar(page);
        await expectMobileAgentSidebarVisible(page);
        await expect(page.getByTestId("sidebar-close")).toHaveCount(0);
        await expect(popover).toHaveCount(0);

        await swipeTouchHorizontal(page, { startX: 280, endX: 20 });
        await expectMobileAgentSidebarHidden(page);
        await expect(popover.getByText("/help", { exact: true }).first()).toBeVisible();
      } finally {
        await agent.cleanup();
      }
    });
  });
});
