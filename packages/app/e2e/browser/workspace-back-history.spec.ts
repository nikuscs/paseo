import { buildHostWorkspaceRoute } from "@/utils/host-routes";
import type { ElementHandle, Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { gotoAppShell, openSettings } from "../support/helpers/app";
import { clickNewChat } from "../support/helpers/launcher";
import { seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { clickSettingsBackToWorkspace } from "../support/helpers/settings";
import { selectWorkspaceInSidebar } from "../support/helpers/sidebar";
import {
  expectSidebarWorkspaceSelected,
  expectWorkspaceHeader,
  waitForSidebarHydration,
} from "../support/helpers/workspace-ui";

async function expectSingleWorkspaceDeck(
  page: Page,
  input: { serverId: string; workspaceId: string; expectedMountedCount: number },
): Promise<void> {
  const currentTestId = `workspace-deck-entry-${input.serverId}:${input.workspaceId}`;
  await expect
    .poll(
      async () =>
        page.locator('[data-testid^="workspace-deck-entry-"]').evaluateAll((elements, targetId) => {
          const entries = elements.map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              testId: element.getAttribute("data-testid"),
              hasLayout: rect.width > 0 && rect.height > 0,
            };
          });
          const current = entries.filter((entry) => entry.testId === targetId);
          return {
            total: entries.length,
            currentCount: current.length,
            visibleCurrent: current.filter((entry) => entry.hasLayout).length,
            hiddenCurrent: current.filter((entry) => !entry.hasLayout).length,
          };
        }, currentTestId),
      { timeout: 15_000 },
    )
    .toEqual({
      total: input.expectedMountedCount,
      currentCount: 1,
      visibleCurrent: 1,
      hiddenCurrent: 0,
    });
}

function getBrowserHistoryLength(page: Page): Promise<number> {
  return page.evaluate(() => window.history.length);
}

async function expectSameDomNode(
  original: ElementHandle<SVGElement | HTMLElement>,
  locator: Locator,
): Promise<void> {
  await expect(locator).toBeVisible({ timeout: 30_000 });
  const current = await locator.elementHandle();
  expect(current).not.toBeNull();
  expect(await original.evaluate((node, candidate) => node === candidate, current)).toBe(true);
}

test.describe("Workspace back history", () => {
  test.describe.configure({ timeout: 120_000 });

  test("records browser back/forward history across workspace switches, Settings, and non-workspace screens without duplicating decks", async ({
    page,
  }) => {
    const serverId = getServerId();
    const workspaceA = await seedWorkspace({ repoPrefix: "back-history-a-" });
    const workspaceB = await seedWorkspace({ repoPrefix: "back-history-b-" });
    const routeA = buildHostWorkspaceRoute(serverId, workspaceA.workspaceId);
    const routeB = buildHostWorkspaceRoute(serverId, workspaceB.workspaceId);

    try {
      await gotoAppShell(page);
      await waitForSidebarHydration(page);

      await test.step("open workspace A then workspace B from the sidebar", async () => {
        await selectWorkspaceInSidebar(page, workspaceA.workspaceId);
        await expect(page).toHaveURL(routeA, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceA.workspaceName,
          subtitle: workspaceA.projectDisplayName,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceA.workspaceId,
          expectedMountedCount: 1,
        });
      });

      await clickNewChat(page);
      const visibleComposer = page.getByTestId("message-input-root").filter({ visible: true });
      await expect(visibleComposer).toBeVisible({ timeout: 30_000 });
      const originalComposerA = await visibleComposer.elementHandle();
      expect(originalComposerA).not.toBeNull();

      await test.step("switch to workspace B from the sidebar", async () => {
        await selectWorkspaceInSidebar(page, workspaceB.workspaceId);
        await expect(page).toHaveURL(routeB, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceB.workspaceName,
          subtitle: workspaceB.projectDisplayName,
        });
        await expectSidebarWorkspaceSelected({
          page,
          serverId,
          workspaceId: workspaceB.workspaceId,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceB.workspaceId,
          expectedMountedCount: 2,
        });
      });

      await test.step("reopening the already-open workspace adds no duplicate history entry", async () => {
        const lengthBefore = await getBrowserHistoryLength(page);
        await selectWorkspaceInSidebar(page, workspaceB.workspaceId);
        await page.waitForTimeout(250);
        const lengthAfter = await getBrowserHistoryLength(page);
        expect(lengthAfter).toBe(lengthBefore);
      });

      await test.step("browser Back from B returns to A in one step, and Forward returns to B", async () => {
        await page.goBack();
        await expect(page).toHaveURL(routeA, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceA.workspaceName,
          subtitle: workspaceA.projectDisplayName,
        });
        await expectSidebarWorkspaceSelected({
          page,
          serverId,
          workspaceId: workspaceA.workspaceId,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceA.workspaceId,
          expectedMountedCount: 2,
        });

        await page.goForward();
        await expect(page).toHaveURL(routeB, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceB.workspaceName,
          subtitle: workspaceB.projectDisplayName,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceB.workspaceId,
          expectedMountedCount: 2,
        });
      });

      await test.step("leaving a non-workspace sidebar screen (History/Sessions) to a workspace lets Back return and Forward return", async () => {
        await page.getByTestId("sidebar-sessions").filter({ visible: true }).first().click();
        await expect(page).toHaveURL(/\/sessions$/, { timeout: 30_000 });

        await selectWorkspaceInSidebar(page, workspaceA.workspaceId);
        await expect(page).toHaveURL(routeA, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceA.workspaceName,
          subtitle: workspaceA.projectDisplayName,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceA.workspaceId,
          expectedMountedCount: 2,
        });

        await page.goBack();
        await expect(page).toHaveURL(/\/sessions$/, { timeout: 30_000 });

        await page.goForward();
        await expect(page).toHaveURL(routeA, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceA.workspaceName,
          subtitle: workspaceA.projectDisplayName,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceA.workspaceId,
          expectedMountedCount: 2,
        });
        await expectSameDomNode(originalComposerA!, visibleComposer);
      });

      await test.step("leaving Settings to a workspace lets Back return to Settings and Forward return to the workspace", async () => {
        await openSettings(page);
        await expect(page).toHaveURL(/\/settings\/general$/, { timeout: 30_000 });

        await clickSettingsBackToWorkspace(page);
        await expect(page).toHaveURL(routeA, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceA.workspaceName,
          subtitle: workspaceA.projectDisplayName,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceA.workspaceId,
          expectedMountedCount: 2,
        });

        await page.goBack();
        await expect(page).toHaveURL(/\/settings\/general$/, { timeout: 30_000 });

        await page.goForward();
        await expect(page).toHaveURL(routeA, { timeout: 30_000 });
        await expectWorkspaceHeader(page, {
          title: workspaceA.workspaceName,
          subtitle: workspaceA.projectDisplayName,
        });
        await expectSingleWorkspaceDeck(page, {
          serverId,
          workspaceId: workspaceA.workspaceId,
          expectedMountedCount: 2,
        });
        await expectSameDomNode(originalComposerA!, visibleComposer);
      });
    } finally {
      await workspaceB.cleanup();
      await workspaceA.cleanup();
    }
  });
});
