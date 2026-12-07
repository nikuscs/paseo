import {
  formatBadgeTooltip,
  splitMentionTags,
  type ComposerBadgeSpec,
  type MentionTagKind,
} from "@/composer/mentions";
import { buildAbsoluteExplorerPath } from "@/utils/explorer-paths";

/*
 * Context-menu actions for reference chips (paths, agents, workspaces, projects). Replies use
 * these for mention tags alongside their file and URL menus; sent messages and the web composer
 * use them for every actionable chip.
 */

export type ChipActionTarget =
  | { kind: "path"; path: string; relativePath?: string }
  | { kind: "agent"; agentId: string }
  | { kind: "workspace"; path: string }
  | { kind: "project"; path: string };

const ABSOLUTE_PATH_RE = /^(?:[\\/]|~(?:[\\/]|$)|[A-Za-z]:[\\/])/;

function mentionTagRef(badge: ComposerBadgeSpec): string {
  const tag = splitMentionTags(badge.text)[0];
  if (tag?.type === "tag") return tag.ref.trim();
  return formatBadgeTooltip(badge.text).trim();
}

/** The target a chip's right-click / long-press menu acts on, or null when it has no menu. */
export function chipActionTarget(
  badge: ComposerBadgeSpec,
  workspaceRoot?: string,
): ChipActionTarget | null {
  if (badge.kind === "file" || badge.kind === "directory") {
    const written = formatBadgeTooltip(badge.text).trim();
    if (!written) return null;
    if (workspaceRoot && !ABSOLUTE_PATH_RE.test(written)) {
      return {
        kind: "path",
        path: buildAbsoluteExplorerPath({ workspaceRoot, entryPath: written }),
        relativePath: written,
      };
    }
    return { kind: "path", path: written };
  }
  if (badge.kind === "agent") {
    const agentId = mentionTagRef(badge);
    return agentId ? { kind: "agent", agentId } : null;
  }
  if (badge.kind === "workspace") {
    const path = mentionTagRef(badge) || badge.projectRootPath?.trim() || "";
    return path ? { kind: "workspace", path } : null;
  }
  if (badge.kind === "project") {
    const path = mentionTagRef(badge) || badge.projectRootPath?.trim() || "";
    return path ? { kind: "project", path } : null;
  }
  return null;
}

/** The target a `paseo-tag:` link in a reply acts on, or null when it has no menu. */
export function tagActionTarget(tag: {
  kind: MentionTagKind;
  ref: string;
}): ChipActionTarget | null {
  const ref = tag.ref.trim();
  if (!ref) return null;
  if (tag.kind === "agent") return { kind: "agent", agentId: ref };
  if (tag.kind === "workspace") return { kind: "workspace", path: ref };
  if (tag.kind === "project") return { kind: "project", path: ref };
  return null;
}
