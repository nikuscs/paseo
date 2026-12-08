import { findSvgIconProblem } from "@getpaseo/plugin";
import type {
  PluginWorkspaceHeaderIcon,
  PluginWorkspaceHeaderIconContext,
} from "@getpaseo/plugin/client";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { isLucideIconName } from "../icons";
import { pluginRegistry } from "../registry";
import type { InstalledPlugin } from "../types";

const SAFE_DATA_IMAGE_URI =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i;

export type ResolvedWorkspaceHeaderIcon =
  | { kind: "lucide"; name: string }
  | { kind: "emoji"; emoji: string }
  | { kind: "svg"; svg: string; color?: string }
  | { kind: "image"; imageUri: string; borderRadiusRatio?: number };

function parseSvgIcon(raw: { svg: string; color?: string }): ResolvedWorkspaceHeaderIcon | null {
  const svg = raw.svg.trim();
  if (!svg || findSvgIconProblem(svg) !== null) return null;
  const color =
    typeof raw.color === "string" && raw.color.trim().length > 0 ? raw.color.trim() : undefined;
  return color ? { kind: "svg", svg, color } : { kind: "svg", svg };
}

function parseImageIcon(raw: {
  imageUri: string;
  borderRadiusRatio?: number;
}): ResolvedWorkspaceHeaderIcon | null {
  const imageUri = raw.imageUri.trim();
  if (!SAFE_DATA_IMAGE_URI.test(imageUri)) return null;
  const ratio =
    typeof raw.borderRadiusRatio === "number" && Number.isFinite(raw.borderRadiusRatio)
      ? Math.max(0, Math.min(0.5, raw.borderRadiusRatio))
      : undefined;
  return ratio !== undefined
    ? { kind: "image", imageUri, borderRadiusRatio: ratio }
    : { kind: "image", imageUri };
}

export function parseWorkspaceHeaderIcon(
  raw: PluginWorkspaceHeaderIcon | null | undefined,
): ResolvedWorkspaceHeaderIcon | null {
  if (raw == null) return null;
  if (typeof raw === "string") {
    const name = raw.trim();
    return name && isLucideIconName(name) ? { kind: "lucide", name } : null;
  }
  if (typeof raw !== "object") return null;
  if ("emoji" in raw && typeof raw.emoji === "string") {
    const emoji = raw.emoji.trim();
    return emoji ? { kind: "emoji", emoji } : null;
  }
  if ("svg" in raw && typeof raw.svg === "string") return parseSvgIcon(raw);
  if ("imageUri" in raw && typeof raw.imageUri === "string") return parseImageIcon(raw);
  return null;
}

export function resolveWorkspaceHeaderIcon(
  plugins: readonly InstalledPlugin[],
  serverId: string,
  context: PluginWorkspaceHeaderIconContext,
): ResolvedWorkspaceHeaderIcon | null {
  for (const plugin of plugins) {
    if (plugin.serverId !== serverId) continue;
    for (const contribution of plugin.workspaceHeaderIcons) {
      try {
        const parsed = parseWorkspaceHeaderIcon(contribution.resolve(context));
        if (parsed) return parsed;
      } catch (error) {
        console.warn(`[Plugins] Workspace header icon failed in ${plugin.id}`, error);
      }
    }
  }
  return null;
}

let revision = 0;
const listeners = new Set<() => void>();
let attachedPlugins: readonly InstalledPlugin[] | null = null;
let releaseRegistry: (() => void) | null = null;
let releaseContributions: Array<() => void> = [];
let scheduledBump = false;

function bump(): void {
  revision += 1;
  for (const listener of listeners) listener();
}

function scheduleBump(): void {
  if (scheduledBump) return;
  scheduledBump = true;
  queueMicrotask(() => {
    scheduledBump = false;
    bump();
  });
}

function releaseAll(): void {
  for (const release of releaseContributions) {
    try {
      release();
    } catch (error) {
      console.warn("[Plugins] Workspace header icon unsubscribe failed", error);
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
    for (const contribution of plugin.workspaceHeaderIcons) {
      if (typeof contribution.subscribe !== "function") continue;
      try {
        releaseContributions.push(contribution.subscribe(() => scheduleBump()));
      } catch (error) {
        console.warn(`[Plugins] Workspace header icon subscribe failed in ${plugin.id}`, error);
      }
    }
  }
}

function subscribeWorkspaceHeaderIcons(listener: () => void): () => void {
  if (listeners.size === 0) {
    attachContributions();
    releaseRegistry = pluginRegistry.subscribe(() => {
      attachContributions();
      bump();
    });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      releaseRegistry?.();
      releaseRegistry = null;
      releaseAll();
      attachedPlugins = null;
    }
  };
}

function getRevision(): number {
  return revision;
}

export function usePluginWorkspaceHeaderIcon(
  serverId: string,
  context: PluginWorkspaceHeaderIconContext | null,
): ResolvedWorkspaceHeaderIcon | null {
  const subscribe = useCallback(subscribeWorkspaceHeaderIcons, []);
  const currentRevision = useSyncExternalStore(subscribe, getRevision, getRevision);
  return useMemo(() => {
    void currentRevision;
    if (!context) return null;
    return resolveWorkspaceHeaderIcon(pluginRegistry.getSnapshot(), serverId, context);
  }, [currentRevision, serverId, context]);
}
