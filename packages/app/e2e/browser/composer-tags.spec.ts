// Fork-owned: the composer's `$`, `#` and `@` tag menus, their badges in sent messages and the
// slash-menu pick ranking. Upstream folded composer-autocomplete.spec.ts into composer.spec.ts;
// these fork tests drive the fork's own Tiptap composer and badge engine, so they live here.
import path from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import {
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
import { parseWsJsonFrame } from "../support/helpers/ws-frames";
import { getServerId } from "../support/helpers/server-id";
import {
  expectMobileAgentSidebarHidden,
  expectMobileAgentSidebarVisible,
  openMobileAgentSidebar,
} from "../support/helpers/sidebar";
import { seedAgentProfiles } from "../support/helpers/agent-profiles";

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
test.describe("Composer tags", () => {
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

  test("lists the most picked slash command nearest the composer", async ({ page }) => {
    await installListCommandsStub(page);
    const agent = await openReadyMockAgent(page);

    try {
      await expectComposerVisible(page);
      const popover = page.getByTestId("composer-autocomplete-popover");
      for (let pick = 0; pick < 2; pick += 1) {
        await fillComposerDraft(page, "/history");
        await popover.getByText("history", { exact: true }).first().click();
        await fillComposerDraft(page, "");
        await expect(popover).toHaveCount(0);
      }

      await fillComposerDraft(page, "/");
      await expect(popover.getByText("history", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      const layout = await dollarMenuLayout(page);
      expect(layout.at(-1)).toBe("/history");

      await page.setViewportSize({ width: 390, height: 844 });
      await fillComposerDraft(page, "");
      await fillComposerDraft(page, "/");
      await expect(popover.getByText("history", { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      expect((await dollarMenuLayout(page)).at(-1)).toBe("/history");
    } finally {
      await agent.cleanup();
    }
  });
});
