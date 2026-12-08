import type { PluginCleanup } from "../contracts.js";
import type { PluginSerializableIcon } from "../icons.js";
import type { PluginText } from "../text.js";

/*
 * `$` mentions in the composer. A source adds rows to the `$` menu; a decorator restyles the
 * mentions Paseo already has (skills, commands, agents, models…) in menus, composer chips, sent
 * messages and Markdown replies. Both stay plain data: no components, so every surface can draw
 * them, native Markdown included.
 */

/** A Lucide icon name, inline SVG, or an emoji. Paseo validates it when it draws. */
export type PluginMentionIcon = PluginSerializableIcon | { readonly emoji: string };

export interface PluginMentionContext {
  /** The host the composer talks to. */
  readonly serverId: string;
}

export interface PluginMentionSelectContext {
  readonly serverId: string;
}

export interface PluginMentionEntry {
  /** Unique within the source; `[[plugin:<pluginId>/<id>|<label>]]` is built from it. */
  readonly id: string;
  readonly label: string;
  /** The row's second line. */
  readonly description?: string;
  /** Extra words the query also matches. */
  readonly keywords?: readonly string[];
  readonly icon?: PluginMentionIcon;
  /** A short tag after the label, such as a provider. */
  readonly tag?: string;
  /** Right-aligned detail, such as a date. */
  readonly trailingText?: string;
  /** List this row when the user has typed nothing. Defaults to the source's `showOnEmpty`. */
  readonly showOnEmpty?: boolean;
  /**
   * The text the message carries when the row is picked. Without `emitText` and `onSelect`, the
   * message carries `[[plugin:<pluginId>/<id>|<label>]]`.
   */
  readonly emitText?: string;
  /** The pill the composer shows for the inserted text. */
  readonly badge?: {
    readonly label?: string;
    readonly icon?: PluginMentionIcon;
  };
  /**
   * Runs instead of inserting a pill: Paseo removes the `$query` and calls this. Use it for rows
   * that act, such as opening a screen.
   */
  onSelect?(context: PluginMentionSelectContext): void | Promise<void>;
}

export interface PluginMentionSourceContribution<Text extends PluginText = string> {
  id: string;
  /** The menu's section heading. */
  title: Text;
  /** Section icon and the default for entries without their own. */
  icon?: PluginMentionIcon;
  /** List this source's rows when the user has typed nothing after the `$`. */
  showOnEmpty?: boolean;
  /** Called when the `$` menu opens, and again after `subscribe` fires. Paseo filters by the typed query. */
  getEntries(context: PluginMentionContext): readonly PluginMentionEntry[];
  /** Calls `listener` when `getEntries` would now return something else. */
  subscribe?(listener: () => void): PluginCleanup;
}

export type PluginMentionTargetKind =
  | "skill"
  | "command"
  | "agent"
  | "workspace"
  | "project"
  | "model"
  | "profile"
  | "plugin";

/** What a decorator is asked about: one mention Paseo shows. */
export interface PluginMentionTarget {
  readonly kind: PluginMentionTargetKind;
  /** The skill or command name, the agent or workspace id, the model id, or the plugin entry ref. */
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** The text the message carries for this mention. */
  readonly text: string;
}

export interface PluginMentionDecoration {
  readonly icon?: PluginMentionIcon;
  /** Menu rows only; chips keep the label the message carries. */
  readonly label?: string;
  readonly description?: string;
  readonly tag?: string;
  readonly trailingText?: string;
  /** Extra words the query also matches. */
  readonly keywords?: readonly string[];
  /** Moves the row up (positive) or down in the `$` and `/` menus. */
  readonly scoreBoost?: number;
}

export interface PluginMentionDecoratorContribution {
  id: string;
  /** Called synchronously for every mention drawn; return nothing to leave it as it is. */
  decorate(target: PluginMentionTarget): PluginMentionDecoration | null | undefined;
  /** Calls `listener` when `decorate` would now answer differently. */
  subscribe?(listener: () => void): PluginCleanup;
}
