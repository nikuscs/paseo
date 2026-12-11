import { defineTranslations } from "@getpaseo/plugin/client";
import { PluginTranslationRuntime } from "@getpaseo/plugin/client/host";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type {
  PluginButton,
  PluginChangesMenuItemButton,
  PluginChangesMenuItemContext,
  PluginSidebarFooterButton,
} from "@getpaseo/plugin/client";
import type { InstalledPlugin } from "../types";
import {
  PluginButtonStore,
  PluginChangesMenuItemStore,
  PluginSidebarFooterIconStore,
  buttonMatches,
} from "./model";
import { buildPluginChangesMenuTarget } from "./changes";
import { buttonPageId } from "./validation";

function installation(): InstalledPlugin {
  return {
    lifetime: new AbortController(),
    locale: "en",
    i18n: new PluginTranslationRuntime({ getLocale: () => "en", subscribe: () => () => {} }),
    id: "review",
    serverId: "host-a",
    clientBundle: "bundle",
    queryClient: new QueryClient(),
    paseo: {} as InstalledPlugin["paseo"],
    invoke: async () => undefined,
    subscribe: () => {
      throw new Error("Subscriptions are not used here");
    },
    cleanup: () => undefined,
    settingsScreens: [],
    surfaces: [],
    sidebarViews: [],
    sidebarItems: { header: [], footer: [] },
    legacySidebarItems: [],
    workspaceRowBadgeItems: [],
    workspaceHeaderIcons: [],
    filePanels: [],
    composerItems: [],
    composerPillItems: [],
    newWorkspaceItems: [],
    workspacePanels: [],
    actions: [],
    keybindings: [],
    commandCenterItems: [],
    clientSlashCommands: [],
    attachmentSources: [],
    themes: [],
    timelineTransformers: [],
    timelineRenderers: [],
    notificationOpenHandlers: [],
    mentionSources: [],
    mentionDecorators: [],
    chatFooterItems: [],
  };
}

function store() {
  return new PluginButtonStore({
    parseIcon(icon) {
      if (icon !== "Scan") throw new Error("Unknown icon");
      return icon;
    },
  });
}

function button(onPress = () => {}): PluginButton {
  return { title: "Review", icon: "Scan", behavior: { kind: "action", onPress } };
}

function footerButton(onPress = () => {}): PluginSidebarFooterButton {
  return { title: "Review", icon: "Scan", behavior: { kind: "action", onPress } };
}

describe("plugin buttons", () => {
  it("updates visibility in place, closes hidden content, and scopes each placement", () => {
    const buttons = store();
    const plugin = installation();
    const header = buttons.addHeaderButton(plugin, {
      id: "review",
      workspaceId: "workspace",
      button: button(),
    });
    buttons.addComposerPill(plugin, {
      id: "review",
      workspaceId: "workspace",
      agentId: "agent",
      button: button(),
    });
    const first = buttons.getSnapshot()[0];
    expect(buttonMatches(first, "host-a", "workspace", null)).toBe(true);
    expect(buttonMatches(first, "host-b", "workspace", null)).toBe(false);
    expect(buttonMatches(first, "host-a", "another-workspace", null)).toBe(false);
    expect(buttonMatches(first, "host-a", "workspace", "agent")).toBe(false);
    expect(buttonMatches(buttons.getSnapshot()[1], "host-a", "workspace", "agent")).toBe(true);
    expect(buttonMatches(buttons.getSnapshot()[1], "host-a", "workspace", "other-agent")).toBe(
      false,
    );
    buttons.setOpen(first.key, true);
    header.update({ visible: false, label: "3 reviews" });
    expect(buttonMatches(buttons.getSnapshot()[0], "host-a", "workspace", null)).toBe(false);
    expect(buttons.getSnapshot()[0].open).toBe(false);
    header.update({ visible: true });
    expect(buttons.getSnapshot().map((entry) => entry.key)).toEqual([first.key, first.key + 1]);
    expect(buttons.getSnapshot()[0].button.label).toBe("3 reviews");
    header.remove();
    header.remove();
    header.update({ visible: true });
    expect(buttons.getSnapshot().map((entry) => entry.placement)).toEqual(["composer"]);
  });

  it("rejects duplicates within a target and validates updates atomically", () => {
    const buttons = store();
    const plugin = installation();
    const contribution = { id: "review", workspaceId: "workspace", button: button() };
    const header = buttons.addHeaderButton(plugin, contribution);
    expect(() => buttons.addHeaderButton(plugin, contribution)).toThrow(
      "Duplicate plugin button: review",
    );
    expect(() => buttons.addHeaderButton(installation(), contribution)).not.toThrow();
    expect(() =>
      buttons.addHeaderButton(plugin, { ...contribution, workspaceId: "other" }),
    ).not.toThrow();
    expect(() => header.update({ title: "Changed", icon: "Invalid" })).toThrow("Unknown icon");
    expect(buttons.getSnapshot()[0].button.title).toBe("Review");
  });

  it("prevents repeated presses and cannot resurrect a removed pending button", async () => {
    const buttons = store();
    let finish = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let calls = 0;
    const registration = buttons.addHeaderButton(installation(), {
      id: "review",
      workspaceId: "workspace",
      button: button(() => {
        calls++;
        return pending;
      }),
    });
    const key = buttons.getSnapshot()[0].key;
    const action = buttons.run(key);
    await buttons.run(key);
    expect(calls).toBe(1);
    expect(buttons.getSnapshot()[0].pending).toBe(true);
    registration.remove();
    finish();
    await action;
    expect(buttons.getSnapshot()).toEqual([]);
  });

  it("allows retry after failure and respects disabled actions and menu ancestors", async () => {
    const buttons = store();
    let calls = 0;
    const registration = buttons.addHeaderButton(installation(), {
      id: "review",
      workspaceId: "workspace",
      button: button(() => {
        if (++calls === 1) throw new Error("Review unavailable");
      }),
    });
    const key = buttons.getSnapshot()[0].key;
    await expect(buttons.run(key)).rejects.toThrow("Review unavailable");
    expect(buttons.getSnapshot()[0].pending).toBe(false);
    await buttons.run(key);
    expect(calls).toBe(2);
    registration.update({ disabled: true });
    await buttons.run(key);
    expect(calls).toBe(2);
    registration.update({
      disabled: false,
      behavior: {
        kind: "menu",
        items: [
          {
            kind: "item",
            id: "nested",
            title: "Nested",
            disabled: true,
            behavior: {
              kind: "menu",
              items: [
                {
                  kind: "item",
                  id: "run",
                  title: "Run",
                  behavior: {
                    kind: "action",
                    onPress() {
                      calls++;
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    });
    await buttons.run(key, ["nested", "run"]);
    expect(calls).toBe(2);
  });
});

it("updates translated tooltips and nested menu labels without closing open content", () => {
  let locale = "en";
  const listeners = new Set<() => void>();
  const plugin = installation();
  plugin.i18n.dispose();
  plugin.i18n = new PluginTranslationRuntime({
    getLocale: () => locale,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
  const translations = defineTranslations({
    resources: {
      en: { title: "Notes", menu: "Open notes" },
      "zh-CN": { title: "笔记", menu: "打开笔记" },
    },
  });
  const buttons = store();
  const registration = buttons.addHeaderButton(plugin, {
    id: "notes",
    workspaceId: "workspace",
    button: {
      title: translations.message("title"),
      icon: "Scan",
      behavior: {
        kind: "menu",
        items: [
          {
            kind: "item",
            id: "open",
            title: translations.message("menu"),
            behavior: { kind: "action", onPress() {} },
          },
        ],
      },
    },
  });
  const original = buttons.getSnapshot()[0];
  buttons.setOpen(original.key, true);
  locale = "zh-CN";
  for (const listener of listeners) listener();
  const translated = buttons.getSnapshot()[0];
  expect(translated.key).toBe(original.key);
  expect(translated.open).toBe(true);
  expect(translated.button.title).toBe("笔记");
  expect(translated.button.behavior).toMatchObject({
    kind: "menu",
    items: [{ title: "打开笔记" }],
  });
  registration.update({ disabled: false });
  locale = "en";
  for (const listener of listeners) listener();
  expect(buttons.getSnapshot()[0].button.title).toBe("Notes");
  registration.remove();
  plugin.i18n.dispose();
  expect(listeners.size).toBe(0);
  expect(buttons.getSnapshot()).toEqual([]);
});

it("keeps the previous descriptor after rejecting an invalid update", () => {
  const buttons = store();
  const plugin = installation();
  const registration = buttons.addHeaderButton(plugin, {
    id: "review",
    workspaceId: "workspace",
    button: button(),
  });
  expect(() => registration.update({ title: "" })).toThrow("Plugin button needs title");
  expect(() => registration.update({ disabled: true })).not.toThrow();
  expect(buttons.getSnapshot()[0].button.title).toBe("Review");
  registration.remove();
  plugin.i18n.dispose();
});

describe("plugin sidebar footer icons", () => {
  function footerStore() {
    return new PluginSidebarFooterIconStore({
      parseIcon(icon) {
        if (icon !== "Scan" && icon !== "Bell") throw new Error("Unknown icon");
        return icon;
      },
    });
  }

  it("registers an icon with no workspace context and one per plugin and id", () => {
    const icons = footerStore();
    const plugin = installation();
    icons.addSidebarFooterIcon(plugin, { id: "review", button: footerButton() });
    const [entry] = icons.getSnapshot();
    expect(entry).toMatchObject({
      id: "review",
      placement: "sidebar-footer",
      context: { context: "sidebar-footer" },
      button: { title: "Review", icon: "Scan", visible: true, disabled: false },
    });
    expect(() =>
      icons.addSidebarFooterIcon(plugin, { id: "review", button: footerButton() }),
    ).toThrow("Duplicate plugin button: review");
    // The same plugin on another host registers its own copy of the icon.
    expect(() =>
      icons.addSidebarFooterIcon(installation(), { id: "review", button: footerButton() }),
    ).not.toThrow();
    expect(() =>
      icons.addSidebarFooterIcon(plugin, { id: "Bad id", button: footerButton() }),
    ).toThrow("Invalid plugin button id");
  });

  it("updates in place, closes open content when hidden, and removes idempotently", () => {
    const icons = footerStore();
    const plugin = installation();
    const registration = icons.addSidebarFooterIcon(plugin, {
      id: "review",
      button: footerButton(),
    });
    const key = icons.getSnapshot()[0].key;
    registration.update({
      title: "Inbox",
      icon: "Bell",
      behavior: { kind: "menu", items: [] },
    });
    icons.setOpen(key, true);
    expect(icons.getSnapshot()[0]).toMatchObject({
      key,
      open: true,
      button: { title: "Inbox", icon: "Bell", behavior: { kind: "menu" } },
    });
    registration.update({ visible: false });
    expect(icons.getSnapshot()[0]).toMatchObject({ key, open: false, button: { visible: false } });
    expect(() => registration.update({ icon: "Missing" })).toThrow("Unknown icon");
    expect(icons.getSnapshot()[0].button.icon).toBe("Bell");
    registration.remove();
    registration.remove();
    registration.update({ visible: true });
    expect(icons.getSnapshot()).toEqual([]);
    plugin.i18n.dispose();
  });

  it("runs actions and keeps keys distinct from header buttons", async () => {
    const icons = footerStore();
    const buttons = store();
    let calls = 0;
    buttons.addHeaderButton(installation(), {
      id: "review",
      workspaceId: "workspace",
      button: button(),
    });
    icons.addSidebarFooterIcon(installation(), {
      id: "review",
      button: footerButton(() => {
        calls++;
      }),
    });
    const key = icons.getSnapshot()[0].key;
    expect(key).not.toBe(buttons.getSnapshot()[0].key);
    await icons.run(key);
    expect(calls).toBe(1);
  });
});

it("keeps an open popover open when update keeps the same popover Content reference, and closes on Content, kind, visible, or disabled change", () => {
  const buttons = store();
  const plugin = installation();
  const FirstPopover = () => null;
  const SecondPopover = () => null;
  const registration = buttons.addComposerPill(plugin, {
    id: "inbox",
    workspaceId: "workspace",
    agentId: "agent",
    button: {
      title: "Inbox",
      icon: "Scan",
      label: "1 decision",
      behavior: { kind: "popover", Content: FirstPopover },
    },
  });
  const key = buttons.getSnapshot()[0].key;
  buttons.setOpen(key, true);
  expect(buttons.getSnapshot()[0].open).toBe(true);

  registration.update({
    label: "2 decisions",
    behavior: { kind: "popover", Content: FirstPopover },
  });
  expect(buttons.getSnapshot()[0].open).toBe(true);
  expect(buttons.getSnapshot()[0].button.label).toBe("2 decisions");

  registration.update({
    behavior: { kind: "popover", Content: SecondPopover },
  });
  expect(buttons.getSnapshot()[0].open).toBe(false);

  buttons.setOpen(key, true);
  registration.update({ disabled: true, behavior: { kind: "popover", Content: SecondPopover } });
  expect(buttons.getSnapshot()[0].open).toBe(false);

  registration.update({ disabled: false });
  buttons.setOpen(key, true);
  registration.update({ visible: false, behavior: { kind: "popover", Content: SecondPopover } });
  expect(buttons.getSnapshot()[0].open).toBe(false);

  registration.update({ visible: true });
  buttons.setOpen(key, true);
  registration.update({ behavior: { kind: "action", onPress() {} } });
  expect(buttons.getSnapshot()[0].open).toBe(false);

  registration.remove();
  plugin.i18n.dispose();
});

it("accepts non-empty trimmed unique menu entry IDs while keeping top-level button IDs kebab-case", async () => {
  const buttons = store();
  const plugin = installation();
  expect(() =>
    buttons.addComposerPill(plugin, {
      id: "D42",
      workspaceId: "workspace",
      agentId: "agent",
      button: button(),
    }),
  ).toThrow("Invalid plugin button id: D42");

  const pressed: string[] = [];
  const registration = buttons.addComposerPill(plugin, {
    id: "inbox",
    workspaceId: "workspace",
    agentId: "agent",
    button: {
      title: "Inbox",
      icon: "Scan",
      behavior: {
        kind: "menu",
        items: [
          {
            kind: "item",
            id: " D42 ",
            title: "Decision 42",
            behavior: { kind: "action", onPress: () => void pressed.push("D42") },
          },
          { kind: "separator", id: "sep_123e4567-e89b-12d3-a456-426614174000" },
          {
            kind: "item",
            id: "550e8400-e29b-41d4-a716-446655440000",
            title: "Decision UUID",
            behavior: { kind: "action", onPress: () => void pressed.push("uuid") },
          },
        ],
      },
    },
  });

  const entry = buttons.getSnapshot()[0];
  expect(entry.button.behavior).toMatchObject({
    kind: "menu",
    items: [
      { kind: "item", id: "D42" },
      { kind: "separator", id: "sep_123e4567-e89b-12d3-a456-426614174000" },
      { kind: "item", id: "550e8400-e29b-41d4-a716-446655440000" },
    ],
  });
  await buttons.run(entry.key, ["D42"]);
  await buttons.run(entry.key, ["550e8400-e29b-41d4-a716-446655440000"]);
  expect(pressed).toEqual(["D42", "uuid"]);

  expect(() =>
    registration.update({
      behavior: {
        kind: "menu",
        items: [
          {
            kind: "item",
            id: "   ",
            title: "Blank",
            behavior: { kind: "action", onPress() {} },
          },
        ],
      },
    }),
  ).toThrow();

  expect(() =>
    registration.update({
      behavior: {
        kind: "menu",
        items: [
          {
            kind: "item",
            id: "D42",
            title: "First",
            behavior: { kind: "action", onPress() {} },
          },
          {
            kind: "item",
            id: " D42 ",
            title: "Duplicate",
            behavior: { kind: "action", onPress() {} },
          },
        ],
      },
    }),
  ).toThrow("Duplicate plugin button menu item: D42");

  expect(() =>
    registration.update({
      behavior: {
        kind: "menu",
        items: [{ kind: "separator", id: "" }],
      },
    }),
  ).toThrow();

  registration.remove();
  plugin.i18n.dispose();
});

it("serializes submenu page IDs without collisions when entry IDs contain slashes", () => {
  expect(buttonPageId(1, ["a/b"])).not.toBe(buttonPageId(1, ["a", "b"]));
  expect(buttonPageId(1, ["D42"])).toBe("plugin-button/1/D42");
});

describe("plugin changes menu items", () => {
  function changesStore() {
    return new PluginChangesMenuItemStore({
      parseIcon(icon) {
        if (icon !== "Scan") throw new Error("Unknown icon");
        return icon;
      },
    });
  }

  function item(
    onPress: PluginChangesMenuItemButton["behavior"] = { kind: "action", onPress: () => {} },
  ): PluginChangesMenuItemButton {
    return { title: "Open in Review", icon: "Scan", behavior: onPress };
  }

  const live: PluginChangesMenuItemContext = {
    context: "changes",
    workspaceId: "workspace",
    cwd: "/repo",
    comparison: {
      kind: "base",
      base: { kind: "rev", rev: "origin/main" },
      head: { kind: "rev", rev: "HEAD" },
      mergeBase: true,
    },
  };

  it("registers one row per plugin and id, updates in place, and removes idempotently", () => {
    const rows = changesStore();
    const plugin = installation();
    const registration = rows.addChangesMenuItem(plugin, { id: "review", button: item() });
    expect(rows.getSnapshot()[0]).toMatchObject({
      id: "review",
      placement: "changes-menu",
      button: { title: "Open in Review", icon: "Scan", visible: true },
    });
    expect(() => rows.addChangesMenuItem(plugin, { id: "review", button: item() })).toThrow(
      "Duplicate plugin button: review",
    );
    registration.update({ visible: false });
    expect(rows.getSnapshot()[0].button.visible).toBe(false);
    registration.remove();
    registration.remove();
    expect(rows.getSnapshot()).toEqual([]);
    plugin.i18n.dispose();
  });

  it("hands an action the live context and a nested menu action too", async () => {
    const rows = changesStore();
    const received: PluginChangesMenuItemContext[] = [];
    rows.addChangesMenuItem(installation(), {
      id: "top",
      button: item({ kind: "action", onPress: (context) => void received.push(context) }),
    });
    rows.addChangesMenuItem(installation(), {
      id: "nested",
      button: item({
        kind: "menu",
        items: [
          {
            kind: "item",
            id: "go",
            title: "Go",
            behavior: { kind: "action", onPress: (context) => void received.push(context) },
          },
        ],
      }),
    });
    const [top, nested] = rows.getSnapshot();
    await rows.run(top.key, [], live);
    await rows.run(nested.key, ["go"], live);
    expect(received).toEqual([live, live]);
  });

  it("describes the comparison the pane shows, or nothing when it cannot", () => {
    const target = (
      comparison: Parameters<typeof buildPluginChangesMenuTarget>[0]["comparison"],
      compare: Parameters<typeof buildPluginChangesMenuTarget>[0]["compare"],
    ) =>
      buildPluginChangesMenuTarget({
        serverId: "host-a",
        workspaceId: "workspace",
        cwd: "/repo",
        comparison,
        compare,
      })?.context.comparison ?? null;
    expect(target({ kind: "uncommitted" }, { mode: "uncommitted" })).toEqual({
      kind: "uncommitted",
      base: { kind: "rev", rev: "HEAD" },
      head: { kind: "worktree" },
      mergeBase: false,
    });
    expect(target({ kind: "base" }, { mode: "base", baseRef: "origin/main" })).toEqual({
      kind: "base",
      base: { kind: "rev", rev: "origin/main" },
      head: { kind: "rev", rev: "HEAD" },
      mergeBase: true,
    });
    expect(target({ kind: "all" }, { mode: "all", baseRef: "main" })).toMatchObject({
      head: { kind: "worktree" },
      mergeBase: true,
    });
    expect(
      target(
        { kind: "lastCommit" },
        { mode: "range", base: { kind: "empty" }, head: { kind: "rev", rev: "HEAD" } },
      ),
    ).toEqual({
      kind: "lastCommit",
      base: { kind: "empty" },
      head: { kind: "rev", rev: "HEAD" },
      mergeBase: false,
    });
    // No base ref yet, or a turn mode still showing the fallback compare: nothing to describe.
    expect(target({ kind: "base" }, { mode: "base" })).toBeNull();
    expect(target({ kind: "lastTurn" }, { mode: "uncommitted" })).toBeNull();
    expect(
      buildPluginChangesMenuTarget({
        serverId: "host-a",
        workspaceId: null,
        cwd: "/repo",
        comparison: { kind: "uncommitted" },
        compare: { mode: "uncommitted" },
      }),
    ).toBeNull();
  });
});

it("warns and skips buttons or menu entries with unknown behavior/item kinds while preserving valid siblings", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const buttons = store();
    const plugin = installation();

    const skipped = buttons.addHeaderButton(plugin, {
      id: "future-btn",
      workspaceId: "workspace",
      button: {
        title: "Future",
        icon: "Scan",
        behavior: { kind: "toggle", checked: true } as never,
      },
    });
    expect(buttons.getSnapshot()).toEqual([]);
    skipped.update({ title: "Changed" });
    skipped.remove();

    const menuRegistration = buttons.addHeaderButton(plugin, {
      id: "menu-btn",
      workspaceId: "workspace",
      button: {
        title: "Menu",
        icon: "Scan",
        behavior: {
          kind: "menu",
          items: [
            { kind: "section_header", id: "hdr", label: "Group" } as never,
            {
              kind: "item",
              id: "future-item",
              title: "Future item",
              behavior: { kind: "toggle" } as never,
            },
            {
              kind: "item",
              id: "valid-item",
              title: "Valid item",
              behavior: { kind: "action", onPress() {} },
            },
          ],
        },
      },
    });
    expect(buttons.getSnapshot()).toHaveLength(1);
    expect(buttons.getSnapshot()[0].button.behavior).toEqual({
      kind: "menu",
      items: [
        {
          kind: "item",
          id: "valid-item",
          title: "Valid item",
          icon: undefined,
          visible: true,
          disabled: false,
          behavior: { kind: "action", onPress: expect.any(Function) },
        },
      ],
    });

    menuRegistration.update({
      behavior: { kind: "future-update" } as never,
    });
    expect(buttons.getSnapshot()[0].button.behavior.kind).toBe("menu");
    expect(warn).toHaveBeenCalled();

    menuRegistration.remove();
    plugin.i18n.dispose();
  } finally {
    vi.restoreAllMocks();
  }
});
