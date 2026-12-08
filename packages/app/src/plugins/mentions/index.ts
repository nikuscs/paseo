import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { PluginMentionDecoration, PluginMentionTarget } from "@getpaseo/plugin/client";
import type { AgentMentionEntry, ComposerBadgeSpec } from "@/composer/mentions";
import { pluginRegistry } from "../registry";
import type { InstalledPlugin } from "../types";
import {
  badgeMentionTarget,
  collectPluginMentionEntries,
  decorateBadgeSpec,
  decorateMentionEntry,
  decorateMentionTarget,
  entryMentionTarget,
  resolvePluginSourceBadgeIcon,
} from "./model";

/*
 * Plugin mentions for the composer, chips and replies. One revision counter moves whenever the
 * installed plugins change or a source or decorator says its answers changed, so open menus,
 * sent messages and Markdown re-read them. Contribution `subscribe` hooks are held only while
 * something listens.
 */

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

function attachContributions(): void {
  const plugins = pluginRegistry.getSnapshot();
  if (plugins === attachedPlugins) return;
  attachedPlugins = plugins;
  releaseAll();
  for (const plugin of plugins) {
    for (const contribution of [...plugin.mentionSources, ...plugin.mentionDecorators]) {
      if (typeof contribution.subscribe !== "function") continue;
      try {
        releaseContributions.push(contribution.subscribe(bump));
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
      if (pluginRegistry.getSnapshot() === attachedPlugins) return;
      attachContributions();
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

/** What the decorators say about a mention now, without subscribing. */
export function decorateMention(
  serverId: string,
  target: PluginMentionTarget,
): PluginMentionDecoration {
  return decorateMentionTarget(pluginRegistry.getSnapshot(), serverId, target);
}

/** The pill with its plugin-given icon, without subscribing: for snapshots taken outside render. */
export function decorateBadge(badge: ComposerBadgeSpec): ComposerBadgeSpec {
  if (!badge.serverId) return badge;
  const target = badgeMentionTarget(badge);
  if (!target) return badge;
  const decorated = decorateBadgeSpec(badge, decorateMention(badge.serverId, target));
  if (decorated.customIcon || decorated.kind !== "plugin") return decorated;
  const sourceIcon = resolvePluginSourceBadgeIcon(
    pluginRegistry.getSnapshot(),
    badge.serverId,
    target.id,
  );
  return sourceIcon ? { ...decorated, customIcon: sourceIcon } : decorated;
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
