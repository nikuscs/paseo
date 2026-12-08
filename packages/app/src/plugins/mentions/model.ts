import type {
  PluginMentionDecoration,
  PluginMentionEntry,
  PluginMentionTarget,
} from "@getpaseo/plugin/client";
import {
  formatMentionTag,
  splitMentionTags,
  type AgentMentionEntry,
  type ComposerBadgeSpec,
} from "@/composer/mentions";
import type { InstalledPlugin } from "../types";
import { mentionIconToBadgeIcon } from "./icon";

/*
 * Plugin mentions, as plain functions of the installed plugins: the `$` rows their sources add,
 * and the decorations their decorators put on mentions Paseo already has. Hooks and the
 * revision that re-renders open menus and chips live in `./index.ts`.
 */

const NO_DECORATION: PluginMentionDecoration = {};

function isUsable(plugin: InstalledPlugin, serverId: string): boolean {
  return plugin.serverId === serverId;
}

/** Plugins in a stable order, so the first decorator to answer a field is the same every time. */
function inPluginOrder(plugins: readonly InstalledPlugin[], serverId: string): InstalledPlugin[] {
  return plugins
    .filter((plugin) => isUsable(plugin, serverId))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function safely<T>(label: string, run: () => T): T | undefined {
  try {
    return run();
  } catch (error) {
    console.warn(`[Plugins] ${label} failed`, error);
    return undefined;
  }
}

/** The ref of a plugin tag: `<pluginId>/<entryId>`. */
export function pluginMentionRef(pluginId: string, entryId: string): string {
  return `${pluginId}/${entryId}`;
}

function entryEmitText(pluginId: string, entry: PluginMentionEntry): string {
  return (
    entry.emitText ?? formatMentionTag("plugin", pluginMentionRef(pluginId, entry.id), entry.label)
  );
}

/** The `$` rows of every plugin source on the host; the menu filters them by the typed query. */
export function collectPluginMentionEntries(
  plugins: readonly InstalledPlugin[],
  serverId: string,
): AgentMentionEntry[] {
  const rows: AgentMentionEntry[] = [];
  for (const plugin of inPluginOrder(plugins, serverId)) {
    for (const source of plugin.mentionSources) {
      const entries =
        safely(`Mention source ${plugin.id}/${source.id}`, () => source.getEntries({ serverId })) ??
        [];
      const sectionTitle = plugin.i18n.resolve(source.title, plugin.locale);
      const seen = new Set<string>();
      for (const entry of entries) {
        if (!entry || typeof entry.id !== "string" || typeof entry.label !== "string") continue;
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        const onSelect = entry.onSelect?.bind(entry);
        rows.push({
          kind: "plugin",
          id: `plugin:${plugin.id}:${source.id}:${entry.id}`,
          label: entry.label,
          description: entry.description ?? "",
          emitText: entryEmitText(plugin.id, entry),
          tag: entry.tag,
          trailingText: entry.trailingText,
          keywords: entry.keywords,
          showOnEmpty: entry.showOnEmpty ?? source.showOnEmpty ?? false,
          sectionTitle,
          badgeLabel: entry.badge?.label,
          customIcon: mentionIconToBadgeIcon(entry.badge?.icon ?? entry.icon ?? source.icon),
          onSelect: onSelect ? () => onSelect({ serverId }) : undefined,
        });
      }
    }
  }
  return rows;
}

/** Combines every decorator's answer: the first plugin to set a field wins it. */
export function decorateMentionTarget(
  plugins: readonly InstalledPlugin[],
  serverId: string,
  target: PluginMentionTarget,
): PluginMentionDecoration {
  let result: Record<string, unknown> | null = null;
  for (const plugin of inPluginOrder(plugins, serverId)) {
    for (const decorator of plugin.mentionDecorators) {
      const decoration = safely(`Mention decorator ${plugin.id}/${decorator.id}`, () =>
        decorator.decorate(target),
      );
      if (!decoration || typeof decoration !== "object") continue;
      for (const [key, value] of Object.entries(decoration)) {
        if (value === undefined) continue;
        result ??= {};
        if (!(key in result)) result[key] = value;
      }
    }
  }
  return (result as PluginMentionDecoration | null) ?? NO_DECORATION;
}

/** What a decorator is asked about a pill: a skill or command by name, the rest by their tag. */
export function badgeMentionTarget(badge: ComposerBadgeSpec): PluginMentionTarget | null {
  const { kind, label, text } = badge;
  if (kind === "skill" || kind === "command") {
    return { kind, id: text.startsWith("/") ? text.slice(1) : label, label, text };
  }
  if (
    kind === "agent" ||
    kind === "workspace" ||
    kind === "project" ||
    kind === "model" ||
    kind === "profile" ||
    kind === "plugin"
  ) {
    const tag = splitMentionTags(text)[0];
    return { kind, id: tag?.type === "tag" ? tag.ref : label, label, text };
  }
  return null;
}

/** The same question for a `$` row, so a menu row and its pill are decorated alike. */
export function entryMentionTarget(entry: AgentMentionEntry): PluginMentionTarget {
  const { kind } = entry;
  const tag = splitMentionTags(entry.emitText)[0];
  const isTag = tag?.type === "tag";
  const id = kind !== "skill" && isTag ? tag.ref : entry.label;
  return {
    kind,
    id,
    label: entry.label,
    description: entry.description || undefined,
    text: entry.emitText,
  };
}

/** The entry with a decoration's fields laid over it; unchanged when there is nothing to lay. */
export function decorateMentionEntry(
  entry: AgentMentionEntry,
  decoration: PluginMentionDecoration,
): AgentMentionEntry {
  if (Object.keys(decoration).length === 0) return entry;
  const icon = entry.customIcon ?? mentionIconToBadgeIcon(decoration.icon);
  return {
    ...entry,
    displayLabel: decoration.label?.trim() || entry.displayLabel,
    description: decoration.description ?? entry.description,
    tag: decoration.tag ?? entry.tag,
    trailingText: decoration.trailingText ?? entry.trailingText,
    keywords: decoration.keywords
      ? [...(entry.keywords ?? []), ...decoration.keywords]
      : entry.keywords,
    scoreBoost: (entry.scoreBoost ?? 0) + (decoration.scoreBoost ?? 0),
    customIcon: icon,
  };
}

/** The pill with the decoration's icon, unless the badge carries an icon of its own. */
export function decorateBadgeSpec(
  badge: ComposerBadgeSpec,
  decoration: PluginMentionDecoration,
): ComposerBadgeSpec {
  if (badge.customIcon) return badge;
  const customIcon = mentionIconToBadgeIcon(decoration.icon);
  return customIcon ? { ...badge, customIcon } : badge;
}

/**
 * Icon for a `[[plugin:<pluginId>/<entryId>|...]]` pill in replies or restored drafts that do not
 * carry `customIcon` directly: looks up the owning plugin's mention source entry (or source icon).
 */
export function resolvePluginSourceBadgeIcon(
  plugins: readonly InstalledPlugin[],
  serverId: string,
  ref: string,
): ComposerBadgeSpec["customIcon"] {
  const slash = ref.indexOf("/");
  if (slash <= 0) return undefined;
  const pluginId = ref.slice(0, slash);
  const entryId = ref.slice(slash + 1);
  const plugin = plugins.find(
    (candidate) => isUsable(candidate, serverId) && candidate.id === pluginId,
  );
  if (!plugin) return undefined;
  for (const source of plugin.mentionSources) {
    const entries =
      safely(`Mention source ${plugin.id}/${source.id}`, () => source.getEntries({ serverId })) ??
      [];
    const match = entries.find((entry) => entry && entry.id === entryId);
    if (match) return mentionIconToBadgeIcon(match.badge?.icon ?? match.icon ?? source.icon);
  }
  return undefined;
}
