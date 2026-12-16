import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { NativeSyntheticEvent, TextInputKeyPressEventData } from "react-native";
import { findSvgIconProblem } from "@getpaseo/plugin";
import { z } from "zod";
import type { EditingTextInputHandle, EditingTextInputProps } from "@/components/ui/text-input";
import {
  badgeSpecFromTag,
  splitKnownBadges,
  splitMentionTags,
  type ComposerBadgeIcon,
  type ComposerBadgeSpec,
  type ComposerTextRange,
} from "@/composer/mentions";
import type { NativePastedFile } from "@/composer/native-pasted-image";

// Editor contract

export interface ComposerEditorSelection {
  start: number;
  end: number;
}

export interface ComposerEditorKeyDownEvent {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  keyCode?: number;
  preventDefault: () => void;
}

/** `TextInput.onKeyPress` as react-native-web and GPUI fire it: the DOM keyboard event's fields. */
export type EditorKeyPressEvent = NativeSyntheticEvent<
  TextInputKeyPressEventData & {
    shiftKey?: boolean;
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    /** Set while an IME composes (CJK input). */
    isComposing?: boolean;
    keyCode?: number;
  }
>;

/** Maps a plain `TextInput` key press to the editor's key-down contract. */
export function keyDownEventFromKeyPress(event: EditorKeyPressEvent): ComposerEditorKeyDownEvent {
  const { key, shiftKey, metaKey, ctrlKey, altKey, isComposing, keyCode } = event.nativeEvent;
  return {
    key,
    shiftKey: shiftKey ?? false,
    metaKey: metaKey ?? false,
    ctrlKey: ctrlKey ?? false,
    altKey: altKey ?? false,
    isComposing: isComposing ?? false,
    keyCode,
    preventDefault: () => event.preventDefault(),
  };
}

export interface InsertBadgesOptions {
  prependSpace?: boolean;
  appendSpace?: boolean;
}

export interface ComposerEditorHandle extends EditingTextInputHandle {
  getSelection(): ComposerEditorSelection;
  insertBadge?(range: ComposerTextRange, badge: ComposerBadgeSpec, appendSpace?: boolean): void;
  insertBadges?(
    range: ComposerTextRange,
    badges: readonly ComposerBadgeSpec[],
    options?: InsertBadgesOptions,
  ): void;
  getBadgeRanges?(): readonly ComposerTextRange[];
}

export interface ComposerEditorProps {
  initialValue?: string;
  onChangeText?: (text: string) => void;
  onSelectionChange?: (selection: ComposerEditorSelection) => void;
  onKeyDown?: (event: ComposerEditorKeyDownEvent) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onPasteImages?: (files: readonly NativePastedFile[]) => void;
  onPasteError?: (message: string) => void;
  onRenderedLinesChange?: (lines: number) => void;
  placeholder?: string;
  accessibilityLabel?: string;
  editable?: boolean;
  scrollEnabled?: boolean;
  submitBehavior?: EditingTextInputProps["submitBehavior"];
  autoFocus?: boolean;
  isMonospace?: boolean;
  minHeight?: number;
  maxHeight?: number;
  paddingRight?: number;
  fullscreen?: boolean;
  style?: EditingTextInputProps["style"];
  /** Android only: the plain editor anchors growing text at these bounds. */
  androidIntrinsicHeight?: EditingTextInputProps["androidIntrinsicHeight"];
  textAlignVertical?: EditingTextInputProps["textAlignVertical"];
  dataSet?: EditingTextInputProps["dataSet"];
  testID?: string;
}

// Document and plain-text offsets

export const COMPOSER_BADGE_NODE_NAME = "composerBadge";

interface MinimalTextDiff {
  start: number;
  previousEnd: number;
  insertedText: string;
}

interface ComposerInlineNodeJson {
  type: string;
  text?: string;
  attrs?: Record<string, string | null>;
}

interface ComposerDocJson {
  type: "doc";
  content: Array<{
    type: "paragraph";
    content?: ComposerInlineNodeJson[];
  }>;
}

function badgeNodeText(node: ProseMirrorNode): string {
  return typeof node.attrs.text === "string" ? node.attrs.text : "";
}

/**
 * Serializes a composer ProseMirror document to the exact plain-text string sent to agents.
 * Paragraphs join with `\n`; inline badges emit their `attrs.text`.
 */
export function serializeDocText(doc: ProseMirrorNode): string {
  const lines: string[] = [];
  doc.forEach((paragraph) => {
    let line = "";
    paragraph.forEach((child) => {
      if (child.isText) {
        line += child.text ?? "";
      } else if (child.type.name === COMPOSER_BADGE_NODE_NAME) {
        line += badgeNodeText(child);
      }
    });
    lines.push(line);
  });
  return lines.join("\n");
}

/** Returns plain-text character ranges occupied by inline badges in the document. */
export function getDocBadgeRanges(doc: ProseMirrorNode): ComposerTextRange[] {
  const ranges: ComposerTextRange[] = [];
  let offset = 0;
  doc.forEach((paragraph, _paragraphOffset, paragraphIndex) => {
    if (paragraphIndex > 0) {
      offset += 1;
    }
    paragraph.forEach((child) => {
      if (child.isText) {
        offset += child.text?.length ?? 0;
      } else if (child.type.name === COMPOSER_BADGE_NODE_NAME) {
        const length = badgeNodeText(child).length;
        ranges.push({ start: offset, end: offset + length });
        offset += length;
      }
    });
  });
  return ranges;
}

/** Maps a ProseMirror document position to its plain-text character offset. */
export function pmPosToTextOffset(doc: ProseMirrorNode, pmPos: number): number {
  let offset = 0;
  let resolved: number | null = null;

  doc.forEach((paragraph, paragraphOffset, paragraphIndex) => {
    if (resolved !== null) return;
    if (paragraphIndex > 0) {
      offset += 1;
    }
    const contentStart = paragraphOffset + 1;
    const contentEnd = contentStart + paragraph.content.size;
    if (pmPos <= contentStart) {
      resolved = offset;
      return;
    }

    paragraph.forEach((child, childOffset) => {
      if (resolved !== null) return;
      const childStart = contentStart + childOffset;
      const childEnd = childStart + child.nodeSize;
      if (child.isText) {
        const len = child.text?.length ?? 0;
        if (pmPos <= childEnd) {
          resolved = offset + Math.min(len, Math.max(0, pmPos - childStart));
          return;
        }
        offset += len;
      } else if (child.type.name === COMPOSER_BADGE_NODE_NAME) {
        const len = badgeNodeText(child).length;
        if (pmPos <= childStart) {
          resolved = offset;
          return;
        }
        if (pmPos <= childEnd) {
          resolved = offset + len;
          return;
        }
        offset += len;
      }
    });

    if (resolved === null && pmPos <= contentEnd) {
      resolved = offset;
    }
  });

  return resolved ?? offset;
}

/**
 * Maps a plain-text character offset to a ProseMirror document position.
 * When an offset lands inside an atomic badge, `bias` picks the start (`"start"`) or end (`"end"`).
 */
export function textOffsetToPmPos(
  doc: ProseMirrorNode,
  targetOffset: number,
  bias: "start" | "end" = "end",
): number {
  const clamped = Math.max(0, targetOffset);
  let offset = 0;
  let lastContentEnd = Math.max(1, doc.content.size - 1);
  let resolved: number | null = null;

  doc.forEach((paragraph, paragraphOffset, paragraphIndex) => {
    if (resolved !== null) return;
    const contentStart = paragraphOffset + 1;
    const contentEnd = contentStart + paragraph.content.size;

    if (paragraphIndex > 0) {
      if (clamped <= offset) {
        resolved = lastContentEnd;
        return;
      }
      offset += 1;
      if (clamped <= offset) {
        resolved = contentStart;
        return;
      }
    }

    paragraph.forEach((child, childOffset) => {
      if (resolved !== null) return;
      const childStart = contentStart + childOffset;
      const childEnd = childStart + child.nodeSize;
      if (child.isText) {
        const len = child.text?.length ?? 0;
        if (clamped <= offset + len) {
          resolved = childStart + (clamped - offset);
          return;
        }
        offset += len;
      } else if (child.type.name === COMPOSER_BADGE_NODE_NAME) {
        const len = badgeNodeText(child).length;
        if (clamped <= offset) {
          resolved = childStart;
          return;
        }
        if (clamped < offset + len) {
          resolved = bias === "start" ? childStart : childEnd;
          return;
        }
        if (clamped === offset + len) {
          resolved = childEnd;
          return;
        }
        offset += len;
      }
    });

    if (resolved === null && clamped <= offset) {
      resolved = contentEnd;
    }
    lastContentEnd = contentEnd;
  });

  return resolved ?? lastContentEnd;
}

/**
 * Computes the minimal single-slice diff between `previousText` and `nextText`,
 * keeping untouched prefixes and suffixes (including any badges inside them) intact.
 */
export function computeMinimalTextDiff(
  previousText: string,
  nextText: string,
): MinimalTextDiff | null {
  if (previousText === nextText) return null;

  const minLength = Math.min(previousText.length, nextText.length);
  let prefixLength = 0;
  while (
    prefixLength < minLength &&
    previousText.charCodeAt(prefixLength) === nextText.charCodeAt(prefixLength)
  ) {
    prefixLength += 1;
  }

  let suffixLength = 0;
  const maxSuffix = minLength - prefixLength;
  while (
    suffixLength < maxSuffix &&
    previousText.charCodeAt(previousText.length - 1 - suffixLength) ===
      nextText.charCodeAt(nextText.length - 1 - suffixLength)
  ) {
    suffixLength += 1;
  }

  return {
    start: prefixLength,
    previousEnd: previousText.length - suffixLength,
    insertedText: nextText.slice(prefixLength, nextText.length - suffixLength),
  };
}

export function buildBadgeNodeJson(badge: ComposerBadgeSpec): ComposerInlineNodeJson {
  return {
    type: COMPOSER_BADGE_NODE_NAME,
    attrs: {
      kind: badge.kind,
      label: badge.label,
      text: badge.text,
      provider: badge.provider ?? null,
      serverId: badge.serverId ?? null,
      profileIcon: badge.profileIcon ?? null,
      profileColor: badge.profileColor ?? null,
      projectRootPath: badge.projectRootPath ?? null,
      customIcon: badge.customIcon ? JSON.stringify(badge.customIcon) : null,
    },
  };
}

const ComposerBadgeIconSchema: z.ZodType<ComposerBadgeIcon> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("emoji"), emoji: z.string() }),
  z.object({ kind: z.literal("lucide"), name: z.string() }),
  z.object({
    kind: z.literal("svg"),
    svg: z.string().refine((svg) => findSvgIconProblem(svg) === null),
  }),
]);

function parseBadgeIconAttr(value: unknown): ComposerBadgeIcon | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const parsed = ComposerBadgeIconSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** The badge a node's (or the native document's) attributes describe. */
export function badgeSpecFromAttrs(attrs: Readonly<Record<string, unknown>>): ComposerBadgeSpec {
  const text = (key: string) => (typeof attrs[key] === "string" ? attrs[key] : undefined);
  const label = text("label") ?? "";
  const spec: ComposerBadgeSpec = {
    kind: (text("kind") as ComposerBadgeSpec["kind"] | undefined) ?? "skill",
    label,
    text: text("text") ?? label,
  };
  const provider = text("provider");
  const serverId = text("serverId");
  const profileIcon = text("profileIcon");
  const profileColor = text("profileColor");
  const projectRootPath = text("projectRootPath");
  if (provider) spec.provider = provider;
  if (serverId) spec.serverId = serverId;
  if (profileIcon) spec.profileIcon = profileIcon;
  if (profileColor) spec.profileColor = profileColor;
  if (projectRootPath) spec.projectRootPath = projectRootPath;
  const customIcon = parseBadgeIconAttr(attrs.customIcon);
  if (customIcon) spec.customIcon = customIcon;
  return spec;
}

/**
 * Splits a single line of text into plain text and badges. Every `[[kind:ref|name]]` tag becomes
 * a badge even with no memory of it, so a draft from another device or an old session keeps its
 * tags. Remembered badges win: they also carry icons the text can't, like an agent's provider.
 */
export function buildInlineNodesFromLine(
  line: string,
  knownBadges?: ReadonlyMap<string, ComposerBadgeSpec>,
): ComposerInlineNodeJson[] {
  return splitMentionTags(line).flatMap((segment): ComposerInlineNodeJson[] => {
    if (segment.type === "tag") {
      return [buildBadgeNodeJson(knownBadges?.get(segment.raw) ?? badgeSpecFromTag(segment))];
    }
    return splitKnownBadges(segment.text, knownBadges).map((part) =>
      typeof part === "string" ? { type: "text", text: part } : buildBadgeNodeJson(part),
    );
  });
}

export function buildDocJsonFromPlainText(
  text: string,
  knownBadges?: ReadonlyMap<string, ComposerBadgeSpec>,
): ComposerDocJson {
  const lines = text.split("\n");
  return {
    type: "doc",
    content: lines.map((line) => {
      const content = buildInlineNodesFromLine(line, knownBadges);
      return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
    }),
  };
}

// Badge memory

const STORAGE_KEY = "paseo.composer.badges.v1";
const MAX_REMEMBERED_BADGES = 200;

const StoredBadgesSchema: z.ZodType<ComposerBadgeSpec[]> = z.array(
  z.object({
    kind: z.enum([
      "skill",
      "command",
      "model",
      "profile",
      "agent",
      "workspace",
      "project",
      "file",
      "directory",
      "image",
      "plugin",
    ]),
    label: z.string(),
    text: z.string(),
    provider: z.string().optional(),
    serverId: z.string().optional(),
    profileIcon: z.string().optional(),
    profileColor: z.string().optional(),
    projectRootPath: z.string().optional(),
    customIcon: ComposerBadgeIconSchema.optional(),
  }),
);

type BadgeStorage = Pick<Storage, "getItem" | "setItem">;

interface BadgeMemory {
  /**
   * Badges by the text they send; the text a draft holds turns back into these badges. Each
   * `remember` replaces the map, so what is built from one map (a scan, the sent-message badges)
   * is current while the map is the same one.
   */
  readonly badges: ReadonlyMap<string, ComposerBadgeSpec>;
  remember(badge: ComposerBadgeSpec): void;
}

/**
 * Drafts persist as plain text. Remembering each inserted badge by the text it sends lets a
 * restored draft, a recalled message or a reloaded page show the badges again. The memory is
 * saved so it survives a reload, capped to the most recent badges.
 */
export function createBadgeMemory(storage: BadgeStorage | null): BadgeMemory {
  let badges = new Map<string, ComposerBadgeSpec>();
  if (storage) {
    try {
      const parsed = StoredBadgesSchema.safeParse(JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]"));
      if (parsed.success) {
        for (const badge of parsed.data) badges.set(badge.text, badge);
      }
    } catch {
      // A corrupt entry only costs the badges; drafts still restore as plain text.
    }
  }
  return {
    get badges() {
      return badges;
    },
    remember(badge) {
      if (!badge.text) return;
      badges = new Map(badges);
      badges.delete(badge.text);
      badges.set(badge.text, badge);
      if (badges.size > MAX_REMEMBERED_BADGES) {
        const oldest = badges.keys().next().value;
        if (oldest !== undefined) badges.delete(oldest);
      }
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify([...badges.values()]));
      } catch {
        // Storage full or blocked: the badges still work for this session.
      }
    },
  };
}
