import { findSvgIconProblem } from "@getpaseo/plugin";
import type {
  PluginMentionDecoration,
  PluginMentionIcon,
  PluginMentionTargetKind,
} from "@getpaseo/plugin/client";
import { z } from "zod";
import type { ComposerBadgeIcon } from "@/composer/mentions";
import { isLucideIconName } from "../icons";
import type { SyncKeyValueStorage } from "./decoration-storage";
import { mentionIconToBadgeIcon } from "./icon";

/*
 * Last-known plugin mention decorations kept synchronously on-device, like `saved-theme.ts` does
 * for plugin themes. Prevents cold-boot flashes back to default icons (e.g. `Sparkles`) while
 * the host's plugin catalog or a plugin's initial RPC/settings fetch is still loading.
 */

const STORAGE_KEY = "@paseo:saved-mention-decorations.v1";
const MAX_SAVED_DECORATIONS = 500;

const SavedIconSchema: z.ZodType<ComposerBadgeIcon> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("emoji"), emoji: z.string().min(1).max(16) }),
  z.object({
    kind: z.literal("lucide"),
    name: z.string().refine((name) => isLucideIconName(name)),
  }),
  z.object({
    kind: z.literal("svg"),
    svg: z.string().refine((svg) => findSvgIconProblem(svg) === null),
  }),
]);

const SavedDecorationEntrySchema = z.object({
  key: z.string().min(1),
  icon: SavedIconSchema.optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  tag: z.string().optional(),
  trailingText: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  scoreBoost: z.number().finite().optional(),
});

const SavedDecorationsSchema = z.array(SavedDecorationEntrySchema);

export interface SavedDecorationRecord {
  icon?: ComposerBadgeIcon;
  label?: string;
  description?: string;
  tag?: string;
  trailingText?: string;
  keywords?: string[];
  scoreBoost?: number;
}

export function badgeIconToMentionIcon(icon: ComposerBadgeIcon): PluginMentionIcon {
  if (icon.kind === "emoji") return { emoji: icon.emoji };
  if (icon.kind === "lucide") return icon.name;
  return { svg: icon.svg };
}

export function savedDecorationKey(
  serverId: string,
  kind: PluginMentionTargetKind,
  id: string,
): string {
  return `${serverId}\0${kind}\0${id}`;
}

export function toSavedDecorationRecord(
  decoration: PluginMentionDecoration,
): SavedDecorationRecord | null {
  const icon = mentionIconToBadgeIcon(decoration.icon);
  const record: SavedDecorationRecord = {};
  if (icon) record.icon = icon;
  if (decoration.label !== undefined) record.label = decoration.label;
  if (decoration.description !== undefined) record.description = decoration.description;
  if (decoration.tag !== undefined) record.tag = decoration.tag;
  if (decoration.trailingText !== undefined) record.trailingText = decoration.trailingText;
  if (decoration.keywords && decoration.keywords.length > 0) {
    record.keywords = [...decoration.keywords];
  }
  if (typeof decoration.scoreBoost === "number" && Number.isFinite(decoration.scoreBoost)) {
    record.scoreBoost = decoration.scoreBoost;
  }
  return Object.keys(record).length > 0 ? record : null;
}

export function fromSavedDecorationRecord(record: SavedDecorationRecord): PluginMentionDecoration {
  return {
    ...(record.icon ? { icon: badgeIconToMentionIcon(record.icon) } : {}),
    ...(record.label !== undefined ? { label: record.label } : {}),
    ...(record.description !== undefined ? { description: record.description } : {}),
    ...(record.tag !== undefined ? { tag: record.tag } : {}),
    ...(record.trailingText !== undefined ? { trailingText: record.trailingText } : {}),
    ...(record.keywords !== undefined ? { keywords: record.keywords } : {}),
    ...(record.scoreBoost !== undefined ? { scoreBoost: record.scoreBoost } : {}),
  };
}

export interface SavedDecorationCache {
  get(key: string): SavedDecorationRecord | undefined;
  set(key: string, record: SavedDecorationRecord): void;
  delete(key: string): void;
  /** Drops cached entries for `serverId` matching `predicate` on their target kind. */
  pruneServer(serverId: string, predicate: (kind: string) => boolean): void;
}

export function createSavedDecorationCache(
  storage: SyncKeyValueStorage | null,
): SavedDecorationCache {
  const entries = new Map<string, SavedDecorationRecord>();
  const serializedByKey = new Map<string, string>();
  let persistScheduled = false;

  if (storage) {
    try {
      const parsed = SavedDecorationsSchema.safeParse(
        JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]"),
      );
      if (parsed.success) {
        for (const item of parsed.data) {
          const { key, ...record } = item;
          entries.set(key, record);
          serializedByKey.set(key, JSON.stringify(record));
        }
      }
    } catch {
      // Corrupt cache drops silently; live decorators still work.
    }
  }

  const flush = () => {
    persistScheduled = false;
    if (!storage) return;
    try {
      const payload: Array<SavedDecorationRecord & { key: string }> = [];
      for (const [key, record] of entries) {
        payload.push(Object.assign({ key }, record));
      }
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage full or blocked: in-memory cache remains usable for the session.
    }
  };

  const schedulePersist = () => {
    if (!storage || persistScheduled) return;
    persistScheduled = true;
    queueMicrotask(flush);
  };

  return {
    get(key) {
      return entries.get(key);
    },
    set(key, record) {
      const serialized = JSON.stringify(record);
      if (serializedByKey.get(key) === serialized) return;
      entries.delete(key);
      entries.set(key, record);
      serializedByKey.set(key, serialized);
      if (entries.size > MAX_SAVED_DECORATIONS) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) {
          entries.delete(oldest);
          serializedByKey.delete(oldest);
        }
      }
      schedulePersist();
    },
    delete(key) {
      if (!entries.delete(key)) return;
      serializedByKey.delete(key);
      schedulePersist();
    },
    pruneServer(serverId, predicate) {
      const prefix = `${serverId}\0`;
      let changed = false;
      for (const key of entries.keys()) {
        if (!key.startsWith(prefix)) continue;
        const nextSep = key.indexOf("\0", prefix.length);
        const kind = nextSep < 0 ? "" : key.slice(prefix.length, nextSep);
        if (!predicate(kind)) continue;
        entries.delete(key);
        serializedByKey.delete(key);
        changed = true;
      }
      if (changed) schedulePersist();
    },
  };
}
