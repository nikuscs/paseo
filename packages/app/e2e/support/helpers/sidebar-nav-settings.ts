import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { openSettings } from "./app";
import { clickSettingsBackToWorkspace, openSettingsSection } from "./settings";
import { expectFooterActionsInline } from "./sidebar-footer-overflow";
import { expectDomTestIdOrder } from "./sidebar";

const APP_SETTINGS_KEY = "@paseo:app-settings";

/** Persisted nav key -> the testID the app shell renders that item with. */
const SHELL_ROW_TEST_IDS = {
  "new-workspace": "sidebar-global-new-workspace",
  search: "sidebar-search",
  schedules: "sidebar-schedules",
} as const;

export type SidebarNavKey = keyof typeof SHELL_ROW_TEST_IDS;

export interface SidebarNavPreference {
  key: string;
  visible: boolean;
}

function shellRowTestID(key: string): string {
  if (key in SHELL_ROW_TEST_IDS) {
    return SHELL_ROW_TEST_IDS[key as SidebarNavKey];
  }
  const [, pluginId, itemId] = key.split(":");
  return `plugin-sidebar-${pluginId}-${itemId}`;
}

// `:visible` rather than a plain testID: the shell keeps a compact copy of the sidebar mounted, so
// the pinned row is the first visible match.
function shellRow(page: Page, key: string): Locator {
  return page.locator(`[data-testid="${shellRowTestID(key)}"]:visible`).first();
}

function settingsRow(page: Page, key: string): Locator {
  return page.getByTestId(`sidebar-nav-item-${key}`);
}

function itemLabel(key: SidebarNavKey): string {
  return {
    "new-workspace": "New workspace",
    search: "Search",
    schedules: "Schedules",
  }[key];
}

export async function seedSidebarNavPreferences(
  page: Page,
  preferences: SidebarNavPreference[],
): Promise<void> {
  await page.addInitScript(
    ({ key, sidebarNavItems }) => {
      const settings = JSON.parse(localStorage.getItem(key) ?? "{}");
      if (settings.sidebarNavItems) return;
      localStorage.setItem(key, JSON.stringify({ ...settings, sidebarNavItems }));
    },
    { key: APP_SETTINGS_KEY, sidebarNavItems: preferences },
  );
}

/** Seeds stored footer rows once; a reload keeps whatever the app wrote since. */
export async function seedSidebarFooterPreferences(
  page: Page,
  preferences: SidebarNavPreference[],
): Promise<void> {
  await page.addInitScript(
    ({ key, sidebarFooterItems }) => {
      const settings = JSON.parse(localStorage.getItem(key) ?? "{}");
      if (settings.sidebarFooterItems) return;
      localStorage.setItem(key, JSON.stringify({ ...settings, sidebarFooterItems }));
    },
    { key: APP_SETTINGS_KEY, sidebarFooterItems: preferences },
  );
}

export async function openSidebarNavSettings(page: Page): Promise<void> {
  await openSettings(page);
  await openSettingsSection(page, "sidebar");
  await expect(page.getByTestId("sidebar-nav-section-footer")).toBeVisible({ timeout: 30_000 });
}

export async function leaveSettings(page: Page): Promise<void> {
  await clickSettingsBackToWorkspace(page);
}

export async function moveSidebarNavItemUp(page: Page, key: string): Promise<void> {
  await settingsRow(page, key).getByRole("button", { name: "Move up", exact: true }).click();
}

export async function setSidebarNavItemVisible(
  page: Page,
  key: string,
  visible: boolean,
  label = key in SHELL_ROW_TEST_IDS ? itemLabel(key as SidebarNavKey) : undefined,
): Promise<void> {
  const toggle = label
    ? settingsRow(page, key).getByRole("switch", {
        name: label,
        exact: true,
      })
    : settingsRow(page, key).getByTestId(`sidebar-nav-toggle-${key}`);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", String(visible));
}

export async function expectSidebarNavSettingsRow(
  page: Page,
  expected: { key: string; label: string; visible: boolean },
): Promise<void> {
  const row = settingsRow(page, expected.key);
  await expect(row).toBeVisible();
  await expect(row.getByText(expected.label, { exact: true })).toBeVisible();
  const toggle = row.getByRole("switch", { name: expected.label, exact: true });
  await expect(toggle).toHaveAccessibleName(expected.label);
  await expect(toggle).toHaveAttribute("aria-checked", String(expected.visible));
}

export async function expectSidebarNavSettingsOrder(page: Page, keys: string[]): Promise<void> {
  await expectTestIdOrder(
    page,
    keys.map((key) => `sidebar-nav-item-${key}`),
    "sidebar nav settings rows",
  );
}

export async function expectSidebarOrder(page: Page, keys: string[]): Promise<void> {
  await expectTestIdOrder(page, keys.map(shellRowTestID), "app shell sidebar rows");
}

export async function expectSidebarItemHidden(page: Page, key: string): Promise<void> {
  const testID =
    key in SHELL_ROW_TEST_IDS
      ? SHELL_ROW_TEST_IDS[key as SidebarNavKey]
      : (() => {
          const [, pluginId, itemId] = key.split(":");
          return `plugin-sidebar-${pluginId}-${itemId}`;
        })();
  await expect(page.locator(`[data-testid="${testID}"]:visible`)).toHaveCount(0);
}

export async function expectStoredSidebarNav(
  page: Page,
  expected: SidebarNavPreference[],
): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((key) => {
          const raw = localStorage.getItem(key);
          return raw ? (JSON.parse(raw).sidebarNavItems ?? null) : null;
        }, APP_SETTINGS_KEY),
      { timeout: 15_000 },
    )
    .toEqual(expected);
}

async function expectTestIdOrder(page: Page, testIDs: string[], subject: string): Promise<void> {
  const selector = testIDs.map((testID) => `[data-testid="${testID}"]:visible`).join(",");
  await expectDomTestIdOrder(page, selector, testIDs, { subject, dedupe: true });
}

/** Persisted footer row key -> the testID the app shell renders that row with. */
function shellFooterTestID(key: string): string {
  if (key === "usage") return "sidebar-usage";
  const [, pluginId, itemId] = key.split(":");
  return `plugin-sidebar-footer-${pluginId}-${itemId}`;
}

function footerSettingsRows(page: Page): Locator {
  return page
    .getByTestId("sidebar-nav-section-footer")
    .locator('[data-testid^="sidebar-nav-item-"]');
}

export async function expectFooterSettingsKeys(page: Page, keys: string[]): Promise<void> {
  await expect
    .poll(async () =>
      (
        await footerSettingsRows(page).evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-testid")),
        )
      ).map((testID) => testID?.replace("sidebar-nav-item-", "")),
    )
    .toEqual(keys);
}

export async function moveFooterItemUp(page: Page, key: string): Promise<void> {
  await page
    .getByTestId("sidebar-nav-section-footer")
    .getByTestId(`sidebar-nav-move-up-${key}`)
    .click();
}

function footerItemSwitch(page: Page, key: string): Locator {
  return page.getByTestId("sidebar-nav-section-footer").getByTestId(`sidebar-nav-toggle-${key}`);
}

export async function setFooterItemVisible(
  page: Page,
  key: string,
  visible: boolean,
): Promise<void> {
  const toggle = footerItemSwitch(page, key);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", String(visible));
}

/** Whether Settings > Sidebar shows a footer item as on. */
export async function expectFooterItemSetting(
  page: Page,
  key: string,
  visible: boolean,
): Promise<void> {
  await expect(footerItemSwitch(page, key)).toHaveAttribute("aria-checked", String(visible));
}

export async function expectFooterOrder(page: Page, keys: string[]): Promise<void> {
  await expectTestIdOrder(page, keys.map(shellFooterTestID), "sidebar footer rows");
}

export async function expectFooterItemHidden(page: Page, key: string): Promise<void> {
  await expect(page.locator(`[data-testid="${shellFooterTestID(key)}"]:visible`)).toHaveCount(0);
}

const FOOTER_ICON_TEST_IDS = [
  "sidebar-add-project",
  "sidebar-usage-icon",
  "sidebar-hosts-trigger",
  "sidebar-schedules",
  "sidebar-help",
  "sidebar-settings",
];

export async function setSidebarNavCompact(page: Page, compact: boolean): Promise<void> {
  const toggle = page.getByTestId("sidebar-nav-compact-toggle");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", String(compact));
}

/**
 * The compact nav: Search with or without its label at the left, then one icon button per key in
 * order, every one on Search's line and inside the sidebar.
 */
export async function expectCompactSidebarNav(
  page: Page,
  expected: { icons: SidebarNavKey[]; searchLabel: boolean; minSize: number },
): Promise<void> {
  const keys: SidebarNavKey[] = ["search", ...expected.icons];
  const testIDs = keys.map((key) => SHELL_ROW_TEST_IDS[key]);
  await expect
    .poll(
      async () => {
        const boxes = await page
          .locator(testIDs.map((testID) => `[data-testid="${testID}"]:visible`).join(","))
          .evaluateAll((elements) =>
            elements.map((element) => {
              const { x, y, width, height } = element.getBoundingClientRect();
              const sidebar = element.closest('[data-testid="sidebar-nav-scroll"]');
              const right = sidebar ? sidebar.getBoundingClientRect().right : 0;
              return { testID: element.getAttribute("data-testid"), x, y, width, height, right };
            }),
          );
        const [search, ...icons] = boxes;
        if (!search) return "no search";
        const centre = search.y + search.height / 2;
        return {
          order: [...boxes].sort((a, b) => a.x - b.x).map((box) => box.testID),
          oneLine: icons.every((box) => Math.abs(box.y + box.height / 2 - centre) < 2),
          inside: boxes.every((box) => box.x + box.width <= box.right + 0.5),
          touchSized: icons.every(
            (box) => box.width >= expected.minSize && box.height >= expected.minSize,
          ),
        };
      },
      { message: "Expected the compact sidebar nav row", timeout: 15_000 },
    )
    .toEqual({ order: testIDs, oneLine: true, inside: true, touchSized: true });
  const label = page
    .locator('[data-testid="sidebar-search"]:visible')
    .getByText("Search", { exact: true });
  await expect(label).toHaveCount(expected.searchLabel ? 1 : 0);
  for (const key of expected.icons) {
    await expect(shellRow(page, key)).toHaveAccessibleName(itemLabel(key));
  }
}

/**
 * One line of icons inside the footer row: Add project, Usage (when the Usage item is off),
 * Hosts, Schedules, Help, and Settings in order. Archived lives in the Workspaces menu.
 */
export async function expectFooterIconRow(
  page: Page,
  input: { usageIcon: boolean },
): Promise<void> {
  const testIDs = FOOTER_ICON_TEST_IDS.filter(
    (testID) => input.usageIcon || testID !== "sidebar-usage-icon",
  );
  await expectFooterActionsInline(page, testIDs);
}

export async function expectFooterSeparator(page: Page, _shown: boolean): Promise<void> {
  await expect(page.locator('[data-testid="sidebar-footer"]:visible')).toHaveCSS(
    "border-top-width",
    "1px",
  );
  await expect(page.locator('[data-testid="sidebar-footer"]:visible')).toHaveCSS(
    "border-top-color",
    "rgba(0, 0, 0, 0)",
  );
  await expect(page.locator('[data-testid="sidebar-footer-bottom-line"]:visible')).toHaveCSS(
    "border-top-width",
    "0px",
  );
  await expect(page.locator('[data-testid="sidebar-footer-separator"]:visible')).toHaveCount(0);
}

export async function hoverFooterAddProject(page: Page): Promise<void> {
  await page.locator('[data-testid="sidebar-add-project"]:visible').hover();
  const tooltip = page.getByTestId("sidebar-add-project-tooltip");
  await expect(tooltip.getByText("Add project", { exact: true })).toBeVisible();
  await expect(tooltip.getByText("Ctrl+O", { exact: true })).toBeVisible();
}

/** Saves a QA screenshot when `PASEO_QA_SCREENSHOT_DIR` is set; a no-op otherwise. */
export async function footerScreenshot(page: Page, name: string): Promise<void> {
  const directory = process.env.PASEO_QA_SCREENSHOT_DIR;
  if (!directory) return;
  await page.waitForTimeout(600);
  await page.addStyleTag({ content: ".__expo_fast_refresh { display: none !important; }" });
  await page.screenshot({ path: path.join(directory, `${name}.png`) });
}
