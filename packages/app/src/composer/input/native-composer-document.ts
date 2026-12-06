import type { ComposerBadgeSpec, ComposerTextRange } from "@/composer/mentions";
import { badgeSpecFromAttrs, buildDocJsonFromPlainText } from "./composer-editor-model";

/**
 * The native composer's document. The native rich input (react-native-enriched-html) speaks
 * HTML and reports selections in displayed characters, where a badge is one inline image. The
 * composer speaks the text a message sends, where a badge is its `[[kind:ref|name]]` tag or
 * command. This module converts between the two; line breaks are "\n" text.
 */

export type NativeComposerSegment =
  | { type: "text"; text: string }
  | { type: "badge"; spec: ComposerBadgeSpec };

/** A badge's snapshot: a local PNG and its size in points. */
export interface NativeBadgeImage {
  uri: string;
  width: number;
  height: number;
}

/** An inline image is one object-replacement character in the native text. */
const BADGE_DISPLAY_LENGTH = 1;

function segmentText(segment: NativeComposerSegment): string {
  return segment.type === "text" ? segment.text : segment.spec.text;
}

function displayLength(segment: NativeComposerSegment): number {
  return segment.type === "text" ? segment.text.length : BADGE_DISPLAY_LENGTH;
}

function normalize(segments: readonly NativeComposerSegment[]): NativeComposerSegment[] {
  const out: NativeComposerSegment[] = [];
  for (const segment of segments) {
    if (segment.type === "text") {
      if (segment.text.length === 0) continue;
      const previous = out[out.length - 1];
      if (previous?.type === "text") {
        out[out.length - 1] = { type: "text", text: previous.text + segment.text };
        continue;
      }
    }
    out.push(segment);
  }
  return out;
}

export function serializeSegments(segments: readonly NativeComposerSegment[]): string {
  return segments.map(segmentText).join("");
}

export function segmentsFromPlainText(
  text: string,
  knownBadges?: ReadonlyMap<string, ComposerBadgeSpec>,
): NativeComposerSegment[] {
  const doc = buildDocJsonFromPlainText(text, knownBadges);
  const segments: NativeComposerSegment[] = [];
  doc.content.forEach((paragraph, index) => {
    if (index > 0) segments.push({ type: "text", text: "\n" });
    for (const node of paragraph.content ?? []) {
      if (node.type === "text") {
        segments.push({ type: "text", text: node.text ?? "" });
        continue;
      }
      const spec = badgeSpecFromAttrs(node.attrs ?? {});
      segments.push({ type: "badge", spec });
    }
  });
  return normalize(segments);
}

// HTML

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeHtmlText(text: string): string {
  return text.replace(/&(#x[\da-fA-F]+|#\d+|[a-zA-Z]+);/g, (entity, body: string) => {
    if (body.startsWith("#x")) return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    if (body.startsWith("#")) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    return NAMED_ENTITIES[body] ?? entity;
  });
}

function parseAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of source.matchAll(/([\w-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    attributes[match[1]!] = match[3] ?? match[4] ?? "";
  }
  return attributes;
}

/**
 * The editor's HTML for a document. Each badge is its snapshot image; `badgeImage` must have
 * one for every badge, and the image URI is how the parser finds the badge again.
 */
export function segmentsToHtml(
  segments: readonly NativeComposerSegment[],
  badgeImage: (spec: ComposerBadgeSpec) => NativeBadgeImage,
): string {
  const lines: string[] = [""];
  for (const segment of segments) {
    if (segment.type === "badge") {
      const image = badgeImage(segment.spec);
      lines[lines.length - 1] +=
        `<img src="${image.uri}" width="${image.width}" height="${image.height}"/>`;
      continue;
    }
    const parts = segment.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push("");
      lines[lines.length - 1] += escapeHtmlText(part);
    });
  }
  const body = lines.map((line) => (line.length > 0 ? `<p>${line}</p>` : "<br>")).join("\n");
  return `<html>\n${body}\n</html>`;
}

const BLOCK_TAGS = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6"]);

/** Collects the editor's HTML into lines; a line is open between block tags. */
class HtmlLines {
  private readonly lines: NativeComposerSegment[][] = [];
  private line: NativeComposerSegment[] | null = null;

  text(text: string): void {
    if (text.length === 0) return;
    if (this.line === null) {
      // Whitespace between blocks is formatting, not content.
      if (text.trim().length === 0) return;
      this.line = [];
    }
    this.line.push({ type: "text", text });
  }

  badge(spec: ComposerBadgeSpec): void {
    this.line ??= [];
    this.line.push({ type: "badge", spec });
  }

  openBlock(): void {
    if (this.line !== null && this.line.length > 0) this.lines.push(this.line);
    this.line = [];
  }

  closeBlock(): void {
    if (this.line !== null) this.lines.push(this.line);
    this.line = null;
  }

  /** Ends the line inside a block, or is an empty line between blocks. */
  lineBreak(): void {
    this.lines.push(this.line ?? []);
    if (this.line !== null) this.line = [];
  }

  segments(): NativeComposerSegment[] {
    const lines =
      this.line !== null && this.line.length > 0 ? [...this.lines, this.line] : this.lines;
    const segments: NativeComposerSegment[] = [];
    lines.forEach((line, index) => {
      if (index > 0) segments.push({ type: "text", text: "\n" });
      segments.push(...line);
    });
    return normalize(segments);
  }
}

/**
 * Parses the editor's HTML back into a document. An image that is not a badge snapshot (pasted
 * from elsewhere) is dropped. Formatting tags the composer never produces keep only their text.
 */
export function segmentsFromHtml(
  html: string,
  badgeByImageUri: (uri: string) => ComposerBadgeSpec | undefined,
): NativeComposerSegment[] {
  const lines = new HtmlLines();
  for (const token of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g)) {
    const [, closing, rawTag, attributeSource, rawText] = token;
    if (rawText !== undefined) {
      lines.text(decodeHtmlText(rawText).replace(/\n/g, ""));
      continue;
    }
    const tag = rawTag!.toLowerCase();
    if (tag === "img") {
      const spec = badgeByImageUri(parseAttributes(attributeSource ?? "").src ?? "");
      if (spec) lines.badge(spec);
    } else if (BLOCK_TAGS.has(tag)) {
      if (closing) lines.closeBlock();
      else lines.openBlock();
    } else if (tag === "br") {
      lines.lineBreak();
    }
  }
  return lines.segments();
}

// Offsets

/** Maps a displayed offset to a sent-text offset; an offset inside a badge snaps to its end. */
export function displayToTextOffset(
  segments: readonly NativeComposerSegment[],
  displayOffset: number,
): number {
  let display = 0;
  let text = 0;
  for (const segment of segments) {
    const length = displayLength(segment);
    const textLength = segmentText(segment).length;
    if (displayOffset <= display + length) {
      if (segment.type === "text") return text + Math.max(0, displayOffset - display);
      return displayOffset <= display ? text : text + textLength;
    }
    display += length;
    text += textLength;
  }
  return text;
}

/** Maps a sent-text offset to a displayed offset; an offset inside a badge snaps to its end. */
export function textToDisplayOffset(
  segments: readonly NativeComposerSegment[],
  textOffset: number,
): number {
  let display = 0;
  let text = 0;
  for (const segment of segments) {
    const length = displayLength(segment);
    const textLength = segmentText(segment).length;
    if (textOffset <= text + textLength) {
      if (segment.type === "text") return display + Math.max(0, textOffset - text);
      return textOffset <= text ? display : display + length;
    }
    display += length;
    text += textLength;
  }
  return display;
}

export function badgeTextRanges(segments: readonly NativeComposerSegment[]): ComposerTextRange[] {
  const ranges: ComposerTextRange[] = [];
  let offset = 0;
  for (const segment of segments) {
    const length = segmentText(segment).length;
    if (segment.type === "badge") ranges.push({ start: offset, end: offset + length });
    offset += length;
  }
  return ranges;
}

/**
 * Replaces a sent-text range with new segments. A badge the range touches is replaced whole.
 * Returns the document and the sent-text offset just after the inserted segments.
 */
export function replaceTextRange(
  segments: readonly NativeComposerSegment[],
  range: ComposerTextRange,
  insert: readonly NativeComposerSegment[],
): { segments: NativeComposerSegment[]; caret: number } {
  const before: NativeComposerSegment[] = [];
  const after: NativeComposerSegment[] = [];
  let offset = 0;
  for (const segment of segments) {
    const text = segmentText(segment);
    const start = offset;
    const end = offset + text.length;
    offset = end;
    if (end <= range.start) {
      before.push(segment);
      continue;
    }
    if (start >= range.end) {
      after.push(segment);
      continue;
    }
    if (segment.type === "badge") continue;
    if (start < range.start)
      before.push({ type: "text", text: text.slice(0, range.start - start) });
    if (end > range.end) after.push({ type: "text", text: text.slice(range.end - start) });
  }
  const head = normalize([...before, ...insert]);
  return { segments: normalize([...head, ...after]), caret: serializeSegments(head).length };
}

/**
 * Text that wraps like the displayed document, for measuring lines: a badge is about as wide
 * as its label plus an em for the icon and padding.
 */
export function segmentsLayoutText(segments: readonly NativeComposerSegment[]): string {
  return segments
    .map((segment) =>
      segment.type === "text" ? segment.text : `\u2003${segment.spec.label}\u2002`,
    )
    .join("");
}
