import type {
  PluginText,
  PluginButtonBehavior,
  PluginButton,
  PluginButtonContext,
  PluginButtonRegistration,
  PluginButtonTarget,
  PluginChangesMenuItemContext,
  PluginChangesMenuItemContribution,
  PluginHeaderButtonContribution,
  PluginComposerPillContribution,
  PluginSidebarFooterIconContext,
  PluginSidebarFooterIconContribution,
} from "@getpaseo/plugin/client";
import type { InstalledPlugin } from "../types";
import {
  requireButtonId,
  validateButton,
  type ButtonValidation,
  type ResolvedPluginButton,
} from "./validation";

export type ButtonPlacement = "header" | "composer" | "sidebar-footer" | "changes-menu";

export interface RegisteredPluginButton<Context extends PluginButtonTarget = PluginButtonContext> {
  /** Unique across every button store, so menus and page ids never confuse two buttons. */
  key: number;
  id: string;
  installation: InstalledPlugin;
  placement: ButtonPlacement;
  context: Context;
  button: ResolvedPluginButton<Context>;
  pending: boolean;
  open: boolean;
}

export type RegisteredSidebarFooterIcon = RegisteredPluginButton<PluginSidebarFooterIconContext>;
export type RegisteredChangesMenuItem = RegisteredPluginButton<PluginChangesMenuItemContext>;

let nextButtonKey = 0;

function resolveAction<Context extends PluginButtonTarget>(
  behavior: PluginButtonBehavior<PluginText, Context>,
  path: readonly string[],
): ((context: Context) => void | Promise<void>) | null {
  if (path.length === 0) return behavior.kind === "action" ? behavior.onPress : null;
  if (behavior.kind !== "menu") return null;
  const item = behavior.items.find((entry) => entry.id === path[0]);
  if (!item || item.kind !== "item" || item.visible === false || item.disabled) return null;
  return resolveAction(item.behavior, path.slice(1));
}

/**
 * Registered buttons of one kind of context: their descriptors, open state, and pending actions.
 * Each placement family keeps its own registry so components receive exactly the context their
 * plugin typed them for.
 */
export class PluginButtonRegistry<Context extends PluginButtonTarget> {
  private entries: readonly RegisteredPluginButton<Context>[] = [];
  private listeners = new Set<() => void>();

  constructor(
    private validation: ButtonValidation,
    /** Whether two registrations of one id from one plugin would land on the same control. */
    private sameTarget: (a: Context, b: Context) => boolean,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): readonly RegisteredPluginButton<Context>[] => this.entries;

  protected register(
    installation: InstalledPlugin,
    input: { id: string; button: PluginButton<PluginText, Context> },
    placement: ButtonPlacement,
    context: Context,
  ): PluginButtonRegistration<PluginText, Context> {
    const id = requireButtonId(input.id);
    const duplicate = this.entries.some(
      (entry) =>
        entry.installation === installation &&
        entry.placement === placement &&
        entry.id === id &&
        this.sameTarget(entry.context, context),
    );
    if (duplicate) throw new Error(`Duplicate plugin button: ${id}`);
    const key = nextButtonKey++;
    let sourceButton = input.button;
    const initialButton = validateButton(sourceButton, this.validation, installation.i18n.resolve);
    if (!initialButton) {
      return { update() {}, remove() {} };
    }
    this.publish([
      ...this.entries,
      {
        key,
        id,
        installation,
        placement,
        context,
        button: initialButton,
        pending: false,
        open: false,
      },
    ]);
    const unsubscribe = installation.i18n.subscribe(() => {
      const button = validateButton(sourceButton, this.validation, installation.i18n.resolve);
      if (button) {
        this.replace(key, { button });
      }
    });
    return {
      update: (patch) => {
        const entry = this.entries.find((candidate) => candidate.key === key);
        if (!entry) return;
        const nextSource = { ...sourceButton, ...patch };
        const button = validateButton(nextSource, this.validation, installation.i18n.resolve);
        if (!button) return;
        sourceButton = nextSource;
        const keepsOpenPopover =
          entry.button.behavior.kind === "popover" &&
          button.behavior.kind === "popover" &&
          entry.button.behavior.Content === button.behavior.Content;
        const close =
          !button.visible || button.disabled || (patch.behavior !== undefined && !keepsOpenPopover);
        this.replace(key, { button, open: close ? false : entry.open });
      },
      remove: () => {
        unsubscribe();
        const next = this.entries.filter((entry) => entry.key !== key);
        if (next.length !== this.entries.length) this.publish(next);
      },
    };
  }

  setOpen(key: number, open: boolean): void {
    const entry = this.entries.find((candidate) => candidate.key === key);
    if (!entry) return;
    if (open && (!entry.button.visible || entry.button.disabled || entry.pending)) return;
    this.replace(key, { open });
  }

  /** `context` is what the action receives; a placement whose context changes passes the live one. */
  async run(key: number, path: readonly string[] = [], context?: Context): Promise<void> {
    const entry = this.entries.find((candidate) => candidate.key === key);
    if (!entry || !entry.button.visible || entry.button.disabled || entry.pending) return;
    const action = resolveAction(entry.button.behavior, path);
    if (!action) return;
    this.replace(key, { pending: true });
    try {
      await action(context ?? entry.context);
    } finally {
      this.replace(key, { pending: false });
    }
  }

  private replace(
    key: number,
    patch: Partial<Pick<RegisteredPluginButton<Context>, "button" | "open" | "pending">>,
  ): void {
    if (!this.entries.some((entry) => entry.key === key)) return;
    this.publish(this.entries.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)));
  }

  private publish(entries: readonly RegisteredPluginButton<Context>[]): void {
    this.entries = entries;
    for (const listener of this.listeners) listener();
  }
}

function sameWorkspaceTarget(a: PluginButtonContext, b: PluginButtonContext): boolean {
  if (a.workspaceId !== b.workspaceId) return false;
  return a.context === "workspace" || (b.context === "agent" && a.agentId === b.agentId);
}

/** Header buttons and composer pills: buttons that belong to a workspace or an agent. */
export class PluginButtonStore extends PluginButtonRegistry<PluginButtonContext> {
  constructor(validation: ButtonValidation) {
    super(validation, sameWorkspaceTarget);
  }

  addHeaderButton(
    installation: InstalledPlugin,
    input: PluginHeaderButtonContribution<PluginText>,
  ): PluginButtonRegistration<PluginText> {
    const workspaceId = input.workspaceId.trim();
    if (!workspaceId) throw new Error("Plugin button needs a workspace");
    return this.register(installation, input, "header", { context: "workspace", workspaceId });
  }

  addComposerPill(
    installation: InstalledPlugin,
    input: PluginComposerPillContribution<PluginText>,
  ): PluginButtonRegistration<PluginText> {
    if (!input.agentId.trim()) throw new Error("Plugin composer pill needs an agent");
    const workspaceId = input.workspaceId.trim();
    if (!workspaceId) throw new Error("Plugin button needs a workspace");
    return this.register(installation, input, "composer", {
      context: "agent",
      workspaceId,
      agentId: input.agentId.trim(),
    });
  }
}

const SIDEBAR_FOOTER_CONTEXT: PluginSidebarFooterIconContext = { context: "sidebar-footer" };

/** Icons in the sidebar footer's bottom row. The footer belongs to no workspace. */
export class PluginSidebarFooterIconStore extends PluginButtonRegistry<PluginSidebarFooterIconContext> {
  constructor(validation: ButtonValidation) {
    super(validation, () => true);
  }

  addSidebarFooterIcon(
    installation: InstalledPlugin,
    input: PluginSidebarFooterIconContribution<PluginText>,
  ): PluginButtonRegistration<PluginText, PluginSidebarFooterIconContext> {
    return this.register(installation, input, "sidebar-footer", SIDEBAR_FOOTER_CONTEXT);
  }
}

/**
 * Registered with no context of its own: the Changes pane owns it and hands every row the context
 * it has when the menu renders. This placeholder only fills the entry.
 */
const CHANGES_MENU_REGISTRATION_CONTEXT: PluginChangesMenuItemContext = {
  context: "changes",
  workspaceId: "",
  cwd: "",
  comparison: {
    kind: "uncommitted",
    base: { kind: "empty" },
    head: { kind: "worktree" },
    mergeBase: false,
  },
};

/** Rows of the Changes pane's options menu, from every workspace of a plugin's host. */
export class PluginChangesMenuItemStore extends PluginButtonRegistry<PluginChangesMenuItemContext> {
  constructor(validation: ButtonValidation) {
    super(validation, () => true);
  }

  addChangesMenuItem(
    installation: InstalledPlugin,
    input: PluginChangesMenuItemContribution<PluginText>,
  ): PluginButtonRegistration<PluginText, PluginChangesMenuItemContext> {
    return this.register(installation, input, "changes-menu", CHANGES_MENU_REGISTRATION_CONTEXT);
  }
}

export function buttonMatches(
  entry: RegisteredPluginButton,
  serverId: string,
  workspaceId: string,
  agentId: string | null,
): boolean {
  if (
    entry.installation.serverId !== serverId ||
    entry.context.workspaceId !== workspaceId ||
    !entry.button.visible
  )
    return false;
  if (agentId === null) return entry.placement === "header";
  return (
    entry.placement === "composer" &&
    entry.context.context === "agent" &&
    entry.context.agentId === agentId
  );
}
