import type { PluginText } from "../text.js";
import type { ComponentType } from "react";
import type { PluginIconProps } from "../icons.js";
import type { PluginHostProps, PluginIcon } from "./contracts.js";

/** The workspace or agent a header button or composer pill belongs to. */
export type PluginButtonContext =
  | { context: "workspace"; workspaceId: string }
  | { context: "agent"; workspaceId: string; agentId: string };

/** A sidebar footer icon belongs to no workspace. */
export interface PluginSidebarFooterIconContext {
  context: "sidebar-footer";
}

/** One end of what the Changes pane compares: a revision, or the empty tree before the first commit. */
export type PluginChangesBase = { kind: "rev"; rev: string } | { kind: "empty" };

/** The other end: a revision, or the working tree with its uncommitted edits. */
export type PluginChangesHead = { kind: "rev"; rev: string } | { kind: "worktree" };

/** What the Changes pane is diffing right now, as plain data a plugin can pass to a tool on the host. */
export interface PluginChangesComparison {
  /**
   * The mode the user picked: `all` (everything on this branch plus uncommitted), `uncommitted`,
   * `base` (committed work against the base branch), `lastCommit`, `commit`, `lastTurn`, or `turn`.
   */
  kind: "all" | "uncommitted" | "base" | "lastCommit" | "commit" | "lastTurn" | "turn";
  base: PluginChangesBase;
  head: PluginChangesHead;
  /** The diff starts at the merge base of `base` and `head`, not at `base` itself. */
  mergeBase: boolean;
}

/** A Changes pane menu item belongs to a workspace and sees what that pane is comparing. */
export interface PluginChangesMenuItemContext {
  context: "changes";
  workspaceId: string;
  /** The checkout directory on the plugin's host. */
  cwd: string;
  comparison: PluginChangesComparison;
}

/** Where a button is drawn. Each placement hands its components its own context. */
export type PluginButtonTarget =
  | PluginButtonContext
  | PluginSidebarFooterIconContext
  | PluginChangesMenuItemContext;

export type PluginButtonIconProps<Context extends PluginButtonTarget = PluginButtonContext> =
  PluginHostProps & Context & PluginIconProps;

export type PluginButtonContentProps<Context extends PluginButtonTarget = PluginButtonContext> =
  PluginHostProps & Context & { close(): void };

export type PluginButtonIcon<Context extends PluginButtonTarget = PluginButtonContext> = PluginIcon<
  PluginButtonIconProps<Context>
>;

export type PluginButtonBehavior<
  Text extends PluginText = string,
  Context extends PluginButtonTarget = PluginButtonContext,
> =
  | { kind: "action"; onPress(context: Context): void | Promise<void> }
  | { kind: "menu"; items: readonly PluginButtonMenuEntry<Text, Context>[] }
  | { kind: "popover"; Content: ComponentType<PluginButtonContentProps<Context>> };
export type PluginButtonMenuEntry<
  Text extends PluginText = string,
  Context extends PluginButtonTarget = PluginButtonContext,
> =
  | { kind: "separator"; id: string }
  | {
      kind: "item";
      id: string;
      title: Text;
      icon?: PluginButtonIcon<Context>;
      visible?: boolean;
      disabled?: boolean;
      behavior: PluginButtonBehavior<Text, Context>;
    };

export interface PluginButton<
  Text extends PluginText = string,
  Context extends PluginButtonTarget = PluginButtonContext,
> {
  title: Text;
  icon: PluginButtonIcon<Context>;
  /**
   * Omit for an icon-only header button. Composer pills use title when omitted. Sidebar footer
   * icons never show a label.
   */
  label?: Text;
  visible?: boolean;
  disabled?: boolean;
  behavior: PluginButtonBehavior<Text, Context>;
}
export interface PluginButtonRegistration<
  Text extends PluginText = string,
  Context extends PluginButtonTarget = PluginButtonContext,
> {
  /** Updates presentation in place. Supply a complete behavior to replace it. */
  update(patch: Partial<PluginButton<Text, Context>>): void;
  /** Idempotent. Updates after removal do nothing. */
  remove(): void;
}
export interface PluginHeaderButtonContribution<Text extends PluginText = string> {
  id: string;
  workspaceId: string;
  button: PluginButton<Text>;
}
export interface PluginComposerPillContribution<
  Text extends PluginText = string,
> extends PluginHeaderButtonContribution<Text> {
  agentId: string;
}

export type PluginSidebarFooterIconProps = PluginButtonIconProps<PluginSidebarFooterIconContext>;
export type PluginSidebarFooterContentProps =
  PluginButtonContentProps<PluginSidebarFooterIconContext>;
export type PluginSidebarFooterButton<Text extends PluginText = string> = PluginButton<
  Text,
  PluginSidebarFooterIconContext
>;
export type PluginSidebarFooterIconRegistration<Text extends PluginText = string> =
  PluginButtonRegistration<Text, PluginSidebarFooterIconContext>;

/** An icon in the sidebar footer's bottom row, next to Add project, Usage, and Hosts. */
export interface PluginSidebarFooterIconContribution<Text extends PluginText = string> {
  id: string;
  button: PluginSidebarFooterButton<Text>;
}

export type PluginChangesMenuItemProps = PluginButtonIconProps<PluginChangesMenuItemContext>;
export type PluginChangesMenuItemContentProps =
  PluginButtonContentProps<PluginChangesMenuItemContext>;
export type PluginChangesMenuItemButton<Text extends PluginText = string> = PluginButton<
  Text,
  PluginChangesMenuItemContext
>;
export type PluginChangesMenuItemRegistration<Text extends PluginText = string> =
  PluginButtonRegistration<Text, PluginChangesMenuItemContext>;

/**
 * A row in the Changes pane's options menu (the ⋮ button), after the built-in rows. It shows in
 * every workspace of the plugin's host. `button.label` is ignored: a row shows its title.
 */
export interface PluginChangesMenuItemContribution<Text extends PluginText = string> {
  id: string;
  button: PluginChangesMenuItemButton<Text>;
}
