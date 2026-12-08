import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { PluginMentionDecoration, PluginMentionTarget } from "@getpaseo/plugin/client";
import type { AgentMentionEntry, ComposerBadgeSpec } from "@/composer/mentions";
import { pluginRegistry } from "../registry";
import type { InstalledPlugin } from "../types";
import { mentionDecorationStorage } from "./decoration-storage";
import {
  badgeMentionTarget,
  collectPluginMentionEntries,
  decorateBadgeSpec,
  decorateMentionEntry,
  decorateMentionTarget,
  entryMentionTarget,
  resolvePluginSourceBadgeIcon,
} from "./model";
import {
  createSavedDecorationCache,
  fromSavedDecorationRecord,
  savedDecorationKey,
  toSavedDecorationRecord,
} from "./saved-decorations";

/*
 * Plugin mentions for the composer, chips and replies. One revision counter moves whenever the
 * installed plugins change or a source or decorator says its answers changed, so open menus,
 * sent messages and Markdown re-read them. Contribution `subscribe` hooks are held only while
 * something listens. Last-known decorations stay on-device so cold boots keep emojis without
 * flashing default icons while plugins load.
 */

const savedDecorations = createSavedDecorationCache(mentionDecorationStorage);
const publishedDecoratorHosts = new Set<string>();
const publishedSourceHosts = new Set<string>();

let revision = 0;
const listeners = new Set<() => void>();
let attachedPlugins: readonly InstalledPlugin[] | null = null;
let releaseRegistry: (() => void) | null = null;
let releaseContributions: Array<() => void> = [];

function bump(): void {
  revision += 1;
  for (const listener of listeners) listener();
}

function releaseAll(): void {
  for (const release of releaseContributions) {
    try {
      release();
    } catch (error) {
      console.warn("[Plugins] Mention subscription cleanup failed", error);
    }
  }
  releaseContributions = [];
}

function hostHasSubscribableDecorators(
  plugins: readonly InstalledPlugin[],
  serverId: string,
): boolean {
  return plugins.some(
    (plugin) =>
      plugin.serverId === serverId &&
      plugin.mentionDecorators.some((decorator) => typeof decorator.subscribe === "function"),
  );
}

function hostHasSubscribableSources(
  plugins: readonly InstalledPlugin[],
  serverId: string,
): boolean {
  return plugins.some(
    (plugin) =>
      plugin.serverId === serverId &&
      plugin.mentionSources.some((source) => typeof source.subscribe === "function"),
  );
}

function attachContributions(): void {
  const plugins = pluginRegistry.getSnapshot();
  if (plugins === attachedPlugins) return;
  const previous = attachedPlugins;
  attachedPlugins = plugins;
  releaseAll();

  const touchedHosts = new Set<string>();
  for (const plugin of previous ?? []) touchedHosts.add(plugin.serverId);
  for (const plugin of plugins) touchedHosts.add(plugin.serverId);
  for (const serverId of touchedHosts) {
    publishedDecoratorHosts.delete(serverId);
    publishedSourceHosts.delete(serverId);
    if (pluginRegistry.getCatalogStatus(serverId) === "ready") {
      if (!plugins.some((p) => p.serverId === serverId && p.mentionDecorators.length > 0)) {
        savedDecorations.pruneServer(serverId, (kind) => kind !== "plugin");
      }
      if (!plugins.some((p) => p.serverId === serverId && p.mentionSources.length > 0)) {
        savedDecorations.pruneServer(serverId, (kind) => kind === "plugin");
      }
    }
  }

  for (const plugin of plugins) {
    for (const source of plugin.mentionSources) {
      if (typeof source.subscribe !== "function") continue;
      try {
        releaseContributions.push(
          source.subscribe(() => {
            publishedSourceHosts.add(plugin.serverId);
            bump();
          }),
        );
      } catch (error) {
        console.warn(`[Plugins] Mention subscribe failed in ${plugin.id}`, error);
      }
    }
    for (const decorator of plugin.mentionDecorators) {
      if (typeof decorator.subscribe !== "function") continue;
      try {
        releaseContributions.push(
          decorator.subscribe(() => {
            publishedDecoratorHosts.add(plugin.serverId);
            bump();
          }),
        );
      } catch (error) {
        console.warn(`[Plugins] Mention subscribe failed in ${plugin.id}`, error);
      }
    }
  }
}

function subscribeMentions(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    attachContributions();
    releaseRegistry = pluginRegistry.subscribe(() => {
      if (pluginRegistry.getSnapshot() !== attachedPlugins) {
        attachContributions();
      }
      bump();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    releaseRegistry?.();
    releaseRegistry = null;
    releaseAll();
    attachedPlugins = null;
  };
}

function getRevision(): number {
  return revision;
}

/** Moves when plugin mention answers may have changed; fold it into whatever caches them. */
export function useMentionRevision(): number {
  return useSyncExternalStore(subscribeMentions, getRevision, getRevision);
}

function shouldUseDecoratorStandIn(plugins: readonly InstalledPlugin[], serverId: string): boolean {
  if (pluginRegistry.getCatalogStatus(serverId) !== "ready") return true;
  return hostHasSubscribableDecorators(plugins, serverId) && !publishedDecoratorHosts.has(serverId);
}

function shouldUseSourceStandIn(plugins: readonly InstalledPlugin[], serverId: string): boolean {
  if (pluginRegistry.getCatalogStatus(serverId) !== "ready") return true;
  return hostHasSubscribableSources(plugins, serverId) && !publishedSourceHosts.has(serverId);
}

/** What the decorators say about a mention now, falling back to the on-device cache while loading. */
export function decorateMention(
  serverId: string,
  target: PluginMentionTarget,
): PluginMentionDecoration {
  const plugins = pluginRegistry.getSnapshot();
  const live = decorateMentionTarget(plugins, serverId, target);
  const cacheKey = savedDecorationKey(serverId, target.kind, target.id);
  const record = toSavedDecorationRecord(live);
  if (record) {
    publishedDecoratorHosts.add(serverId);
    savedDecorations.set(cacheKey, record);
    return live;
  }
  if (shouldUseDecoratorStandIn(plugins, serverId)) {
    const cached = savedDecorations.get(cacheKey);
    if (cached) return fromSavedDecorationRecord(cached);
  } else {
    savedDecorations.delete(cacheKey);
  }
  return live;
}

/** The pill with its plugin-given icon, without subscribing: for snapshots taken outside render. */
export function decorateBadge(badge: ComposerBadgeSpec): ComposerBadgeSpec {
  if (!badge.serverId) return badge;
  const target = badgeMentionTarget(badge);
  if (!target) return badge;
  const decorated = decorateBadgeSpec(badge, decorateMention(badge.serverId, target));
  if (decorated.customIcon || decorated.kind !== "plugin") return decorated;
  const plugins = pluginRegistry.getSnapshot();
  const sourceIcon = resolvePluginSourceBadgeIcon(plugins, badge.serverId, target.id);
  const cacheKey = savedDecorationKey(badge.serverId, "plugin", target.id);
  if (sourceIcon) {
    publishedSourceHosts.add(badge.serverId);
    savedDecorations.set(cacheKey, { icon: sourceIcon });
    return { ...decorated, customIcon: sourceIcon };
  }
  if (shouldUseSourceStandIn(plugins, badge.serverId)) {
    const cachedIcon = savedDecorations.get(cacheKey)?.icon;
    if (cachedIcon) return { ...decorated, customIcon: cachedIcon };
  } else {
    savedDecorations.delete(cacheKey);
  }
  return decorated;
}

/** The pill as the active decorators draw it; draws again when they change. */
export function useDecoratedBadge(badge: ComposerBadgeSpec): ComposerBadgeSpec {
  const mentionRevision = useMentionRevision();
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the revision is the cache key
  return useMemo(() => decorateBadge(badge), [badge, mentionRevision]);
}

const NO_ENTRIES: AgentMentionEntry[] = [];

/** The host's plugin `$` rows, and a function that lays decorations over any row. */
export function usePluginMentions(input: { serverId: string; enabled: boolean }): {
  entries: AgentMentionEntry[];
  decorateEntries(entries: readonly AgentMentionEntry[]): AgentMentionEntry[];
  /** What the decorators say about one mention, for rows built outside `$`, such as `/` commands. */
  decorate(target: PluginMentionTarget): PluginMentionDecoration;
} {
  const { serverId, enabled } = input;
  const mentionRevision = useMentionRevision();
  const entries = useMemo(
    () =>
      enabled && serverId
        ? collectPluginMentionEntries(pluginRegistry.getSnapshot(), serverId)
        : NO_ENTRIES,
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the revision is the cache key
    [enabled, serverId, mentionRevision],
  );
  const decorateEntries = useCallback(
    (rows: readonly AgentMentionEntry[]) =>
      rows.map((row) =>
        decorateMentionEntry(row, decorateMention(serverId, entryMentionTarget(row))),
      ),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the revision is the cache key
    [serverId, mentionRevision],
  );
  const decorate = useCallback(
    (target: PluginMentionTarget) => decorateMention(serverId, target),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the revision is the cache key
    [serverId, mentionRevision],
  );
  return { entries, decorateEntries, decorate };
}
