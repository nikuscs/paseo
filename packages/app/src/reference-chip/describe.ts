import { matchCommandLink } from "@/agent-commands";
import { classifyAssistantFileLink } from "@/assistant-file-links";
import {
  badgeSpecFromTag,
  formatMentionTag,
  parseMentionTagLink,
  type ComposerBadgeSpec,
} from "@/composer/mentions";

/*
 * Which links in a reply are references, and the chip each one shows. Web and native markdown
 * both ask this, so a link reads the same on every platform. Web links stay plain links.
 */

export interface LinkReferenceInput {
  url: string;
  sourceType?: "markdown" | "text" | "inline-code";
  /** What the link shows; a markdown link's own words stay the chip's label. */
  text?: string;
  commandNames?: ReadonlySet<string> | null;
  /** The commands that are skills; a `/name` link to one is a skill chip, not a command chip. */
  skillNames?: ReadonlySet<string> | null;
  serverId?: string;
  workspaceRoot?: string;
}

/** The last segment of a path, after any trailing separator. */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1);
}

/** `app.ts:12`, `app.ts:12-20`: the file's name and the lines it points at. */
export function fileChipLabel(target: {
  path: string;
  lineStart?: number;
  lineEnd?: number;
}): string {
  const name = baseName(target.path) || target.path;
  if (target.lineStart === undefined) return name;
  const end =
    target.lineEnd !== undefined && target.lineEnd !== target.lineStart ? `-${target.lineEnd}` : "";
  return `${name}:${target.lineStart}${end}`;
}

/** Whether a markdown link's words are only its destination, so the chip may shorten them. */
function showsItsDestination(text: string | undefined, url: string, path: string): boolean {
  if (text === undefined) return true;
  const shown = text.trim();
  return shown === url || shown === path || shown === baseName(path);
}

export function describeLinkReference(input: LinkReferenceInput): ComposerBadgeSpec | null {
  const { url, sourceType, text } = input;
  const tag = parseMentionTagLink(url);
  if (tag) {
    const name = text?.trim() || tag.ref;
    const raw = formatMentionTag(tag.kind, tag.ref, name);
    const spec = badgeSpecFromTag({ type: "tag", kind: tag.kind, ref: tag.ref, name, raw });
    return input.serverId ? { ...spec, serverId: input.serverId } : spec;
  }
  if (input.commandNames && matchCommandLink(url, sourceType, input.commandNames)) {
    const name = url.slice(1);
    const spec: ComposerBadgeSpec = {
      kind: input.skillNames?.has(name) ? "skill" : "command",
      label: name,
      text: url,
    };
    return input.serverId ? { ...spec, serverId: input.serverId } : spec;
  }
  const explicitLink = sourceType === undefined || sourceType === "markdown";
  const classification = classifyAssistantFileLink(url, {
    workspaceRoot: input.workspaceRoot,
    explicitLink,
    decodeHref: explicitLink,
  });
  if (!classification || classification.kind === "external") return null;
  const { target } = classification;
  // Without asking the host, only a trailing separator says a path is a folder.
  const isDirectory = /[\\/]$/.test(url.split("#")[0] ?? url);
  const label =
    explicitLink && !showsItsDestination(text, url, target.path)
      ? (text ?? "").trim()
      : fileChipLabel(target);
  return { kind: isDirectory ? "directory" : "file", label, text: url };
}
