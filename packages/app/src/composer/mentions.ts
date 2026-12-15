import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import type { AgentProfile } from "@getpaseo/protocol/messages";
import {
  compareMatchScores,
  type MatchScore,
  scoreTextFields,
} from "@getpaseo/protocol/search/text-match";
import { filterSelectableModels } from "@/provider-selection/model-catalog";
import { resolveProviderLabel } from "@/utils/provider-definitions";
import { shortenPath } from "@/utils/shorten-path";

/*
 * Inline tags in the composer: `/skill`, `$agent`, `$model`, `$project/workspace`, `@file`.
 * Everything here is plain logic shared by the web editor, the phone input and the chat.
 */

// Badges

export type ComposerBadgeKind =
  | "skill"
  | "command"
  | "model"
  | "profile"
  | "agent"
  | "workspace"
  | "project"
  | "file"
  | "directory"
  | "image"
  | "plugin";

/**
 * An icon that overrides a badge's kind icon. Serializable so it survives drafts and the badge
 * memory; plugin icons are validated once, at registration, before they reach a badge.
 */
export type ComposerBadgeIcon =
  | { kind: "emoji"; emoji: string }
  | { kind: "lucide"; name: string }
  | { kind: "svg"; svg: string };

export interface ComposerBadgeSpec {
  kind: ComposerBadgeKind;
  /** Short label rendered inside the inline badge. */
  label: string;
  /** Plain text emitted when serializing or submitting the composer. */
  text: string;
  /** Provider ID for rendering provider brand icons on model, profile and agent badges. */
  provider?: string;
  /** Host server ID for dynamic provider snapshot SVG icons. */
  serverId?: string;
  /** Saved profile icon key when kind === "profile". */
  profileIcon?: string;
  /** Saved profile color key when kind === "profile". */
  profileColor?: string;
  /** Project folder when kind is "project" or "workspace", for the project icon. */
  projectRootPath?: string;
  /** Replaces the kind's icon, for example a plugin's emoji on a skill. */
  customIcon?: ComposerBadgeIcon;
}

export interface ComposerTextRange {
  start: number;
  end: number;
}

/** Hover text for a badge: what it points at (id, folder, model or path), without the wrapper. */
export function formatBadgeTooltip(text: string): string {
  const tag = /^\[\[([a-z]+):([^|\]]+)\|([^\]]*)\]\]$/.exec(text);
  if (tag) return tag[1] === "image" ? tag[3] || tag[2] : tag[2];
  const quoted = text.length >= 2 && text.startsWith('"') && text.endsWith('"');
  return quoted ? text.slice(1, -1) : text;
}

// Triggers and search

export interface TriggerMentionRange {
  start: number;
  end: number;
  query: string;
}

const INVALID_QUERY_CHARS = /[\r\n"'<>#$]/;
const STARTS_WITH_LETTER = /^\p{L}/u;
/** Names are short; past this a `$…` is prose, and the menu stops chasing it. */
const MAX_AGENT_MENTION_QUERY_LENGTH = 80;

function compactSearchText(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** How the tag menu matches, shared with its highlighter so a mark never claims a missed match. */
export const MENTION_MATCH_OPTIONS = { typoTolerant: true } as const;

/**
 * A query typed without spaces, `opus5.5med`, has to reach "Opus 5.5 Medium": compare
 * with spaces and punctuation dropped. Only fields that contain the whole compacted query
 * count; a letter-by-letter match across a long title is noise.
 *
 * Typos come last, once neither exact form matched: `igerkile` still finds "igerslike", but a
 * typo reading never outranks the compacted exact one.
 */
function scoreFields(query: string, fields: string[]): MatchScore | null {
  const direct = scoreTextFields(query, fields);
  if (direct) return direct;
  const compactQuery = compactSearchText(query);
  if (compactQuery.length === 0) return null;
  const containing = fields.map(compactSearchText).filter((field) => field.includes(compactQuery));
  const compact = containing.length > 0 ? scoreTextFields(compactQuery, containing) : null;
  return compact ?? scoreTextFields(query, fields, MENTION_MATCH_OPTIONS);
}

// The `[[kind:ref|name]]` tag

/** Kinds sent as `[[kind:ref|name]]`. Skills stay `/name` and files stay quoted paths. */
export type MentionTagKind =
  | "agent"
  | "workspace"
  | "project"
  | "model"
  | "profile"
  | "image"
  | "plugin";

const MENTION_TAG_KINDS: readonly MentionTagKind[] = [
  "agent",
  "workspace",
  "project",
  "model",
  "profile",
  "image",
  "plugin",
];

/** Percent escapes for the ref characters that would end a tag early, and `%` itself. */
const REF_ESCAPES: Readonly<Record<string, string>> = {
  "%": "%25",
  "]": "%5D",
  "|": "%7C",
  "\n": "%0A",
  "\r": "%0D",
};
const REF_UNESCAPES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(REF_ESCAPES).map(([char, escape]) => [escape, char]),
);

function encodeMentionRef(ref: string): string {
  return ref.replace(/[%\]|\n\r]/g, (char) => REF_ESCAPES[char]!);
}

function decodeMentionRef(ref: string): string {
  return ref.replace(/%(?:25|5D|7C|0A|0D)/gi, (escape) => REF_UNESCAPES[escape.toUpperCase()]!);
}

/**
 * `[[agent:3c0d8390-…|Fix login]]`: what the tag points at (an id, folder or model) before the
 * bar, the name people read after it. Not markdown, so no renderer turns it into a link, and one
 * pattern finds it in sent messages. The ref percent-escapes `%`, `]`, `|` and line breaks, which
 * `splitMentionTags` reverses. The name is only read, so its whitespace collapses to spaces and
 * its brackets and bars become plain characters. Either way the tag closes where the pattern
 * expects.
 */
/** Normalizes a tag's display name so it never contains syntax characters or line breaks. */
export function sanitizeMentionTagName(name: string): string {
  return name
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\|/g, "/")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")");
}

export function formatMentionTag(kind: MentionTagKind, ref: string, name: string): string {
  return `[[${kind}:${encodeMentionRef(ref)}|${sanitizeMentionTagName(name)}]]`;
}

const MENTION_TAG_PATTERN =
  /\[\[(agent|workspace|project|model|profile|image|plugin):([^|\]\n]+)\|([^\]\n]*)\]\]/g;
const LEADING_SKILL_PATTERN = /^\/([A-Za-z][\w:.-]*)(?=\s|$)/;

export interface MentionTagSegment {
  type: "tag";
  kind: MentionTagKind;
  ref: string;
  name: string;
  raw: string;
}

export interface MentionTextSegment {
  type: "text";
  text: string;
}

export interface MentionBadgeSegment {
  type: "badge";
  badge: ComposerBadgeSpec;
  raw: string;
}

export type MentionSegment =
  | MentionTextSegment
  | { type: "skill"; name: string; raw: string }
  | MentionBadgeSegment
  | MentionTagSegment;

function isMentionTagKind(value: string): value is MentionTagKind {
  return (MENTION_TAG_KINDS as readonly string[]).includes(value);
}

/** Splits text into plain runs and `[[kind:ref|name]]` tags. */
export function splitMentionTags(text: string): Array<MentionTextSegment | MentionTagSegment> {
  const segments: Array<MentionTextSegment | MentionTagSegment> = [];
  let cursor = 0;
  for (const match of text.matchAll(MENTION_TAG_PATTERN)) {
    const index = match.index ?? 0;
    if (!isMentionTagKind(match[1])) continue;
    if (index > cursor) segments.push({ type: "text", text: text.slice(cursor, index) });
    segments.push({
      type: "tag",
      kind: match[1],
      ref: decodeMentionRef(match[2]),
      name: match[3],
      raw: match[0],
    });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) segments.push({ type: "text", text: text.slice(cursor) });
  return segments;
}

const TOKEN_BOUNDARY_BEFORE = /(?:^|[\s([{"'])$/;
const TOKEN_BOUNDARY_AFTER = /^(?:$|[\s.,;:!?)\]}"'])/;

interface BadgeScan {
  /** Longest first, so the longest known badge text wins at each position. */
  tokens: string[];
  firstCharacters: Set<string>;
}

// A known-badges map is replaced, never changed, when the memory learns a badge (see
// `createBadgeMemory`), so a scan prepared for a map stays right for it.
const badgeScans = new WeakMap<ReadonlyMap<string, ComposerBadgeSpec>, BadgeScan>();

function badgeScan(knownBadges: ReadonlyMap<string, ComposerBadgeSpec>): BadgeScan {
  const cached = badgeScans.get(knownBadges);
  if (cached) return cached;
  // Tags are split out before the scan, so a remembered tag is never a token.
  const tokens = [...knownBadges.keys()]
    .filter((token) => token.length > 0 && !token.startsWith("[["))
    .sort((a, b) => b.length - a.length);
  const scan = { tokens, firstCharacters: new Set(tokens.map((token) => token.charAt(0))) };
  badgeScans.set(knownBadges, scan);
  return scan;
}

/**
 * Splits a run of text into plain text and known badges. The longest known badge text wins at
 * each position, and a match needs token boundaries so `/review` never matches inside
 * `/review-pr` or `src/review`.
 */
export function splitKnownBadges(
  text: string,
  knownBadges?: ReadonlyMap<string, ComposerBadgeSpec>,
): Array<string | ComposerBadgeSpec> {
  if (text.length === 0) return [];
  if (!knownBadges) return [text];
  const { tokens: orderedTokens, firstCharacters } = badgeScan(knownBadges);
  if (orderedTokens.length === 0) return [text];

  const parts: Array<string | ComposerBadgeSpec> = [];
  let plainStart = 0;
  let cursor = 0;

  while (cursor < text.length) {
    let matchedBadge: ComposerBadgeSpec | null = null;
    if (firstCharacters.has(text.charAt(cursor))) {
      for (const token of orderedTokens) {
        if (!text.startsWith(token, cursor)) continue;
        const before = text.charAt(cursor - 1);
        const after = text.charAt(cursor + token.length);
        if (
          (before === "" || TOKEN_BOUNDARY_BEFORE.test(before)) &&
          (after === "" || TOKEN_BOUNDARY_AFTER.test(after))
        ) {
          matchedBadge = knownBadges.get(token) ?? null;
          break;
        }
      }
    }

    if (matchedBadge) {
      if (cursor > plainStart) parts.push(text.slice(plainStart, cursor));
      parts.push(matchedBadge);
      cursor += matchedBadge.text.length;
      plainStart = cursor;
    } else {
      cursor += 1;
    }
  }

  if (plainStart < text.length) parts.push(text.slice(plainStart));
  return parts;
}

// A fenced block runs to its closing fence or the end of the message; an inline span closes on
// its line.
const CODE_PATTERN = /```[\s\S]*?(?:```|$)|`[^`\n]+`/g;

function parseTextAndTags(
  text: string,
  knownBadges: ReadonlyMap<string, ComposerBadgeSpec> | undefined,
): MentionSegment[] {
  return splitMentionTags(text).flatMap((segment): MentionSegment[] => {
    if (segment.type === "tag") return [segment];
    return splitKnownBadges(segment.text, knownBadges).map((part) => {
      if (typeof part === "string") return { type: "text", text: part };
      return { type: "badge", badge: part, raw: part.text };
    });
  });
}

/**
 * Splits a sent message for the chat. A `/skill` counts at the very start, where agents run it,
 * known or not. Elsewhere a slash is as likely to be a path like `/tmp`, so only text the
 * composer knew as a badge (a picked skill, file or directory) becomes one, and not inside
 * backticks, where it is code.
 */
export function parseMentionSegments(
  text: string,
  knownBadges?: ReadonlyMap<string, ComposerBadgeSpec>,
): MentionSegment[] {
  const leading = LEADING_SKILL_PATTERN.exec(text);
  const rest = leading ? text.slice(leading[0].length) : text;
  const segments: MentionSegment[] = [];
  const add = (parsed: MentionSegment[]) => {
    for (const segment of parsed) {
      const last = segments.at(-1);
      if (segment.type === "text" && last?.type === "text") last.text += segment.text;
      else segments.push(segment);
    }
  };
  if (leading) {
    const known = knownBadges?.get(leading[0]);
    add([
      known
        ? { type: "badge", badge: known, raw: leading[0] }
        : { type: "skill", name: leading[1], raw: leading[0] },
    ]);
  }
  let cursor = 0;
  for (const code of rest.matchAll(CODE_PATTERN)) {
    add(parseTextAndTags(rest.slice(cursor, code.index), knownBadges));
    add(parseTextAndTags(code[0], undefined));
    cursor = code.index + code[0].length;
  }
  add(parseTextAndTags(rest.slice(cursor), knownBadges));
  return segments;
}

const MENTION_LINK_SCHEME = "paseo-tag:";

/** The link a reply uses for a tag: `paseo-tag:agent/<id>`. */
export function mentionTagLink(tag: MentionTagSegment): string {
  return `${MENTION_LINK_SCHEME}${tag.kind}/${encodeURIComponent(tag.ref)}`;
}

export function parseMentionTagLink(url: string): { kind: MentionTagKind; ref: string } | null {
  if (!url.startsWith(MENTION_LINK_SCHEME)) return null;
  const rest = url.slice(MENTION_LINK_SCHEME.length);
  const slash = rest.indexOf("/");
  const kind = rest.slice(0, slash);
  if (slash < 0 || !isMentionTagKind(kind)) return null;
  try {
    return { kind, ref: decodeURIComponent(rest.slice(slash + 1)) };
  } catch {
    return null;
  }
}

/** The badge a sent tag stands for, with what its icon needs read back from the ref. */
export function badgeSpecFromTag(tag: MentionTagSegment): ComposerBadgeSpec {
  const spec: ComposerBadgeSpec = { kind: tag.kind, label: tag.name, text: tag.raw };
  if (tag.kind === "model") spec.provider = tag.ref.split("/")[0];
  if (tag.kind === "project" || tag.kind === "workspace") spec.projectRootPath = tag.ref;
  return spec;
}

// Picking a trigger row

interface ApplyTriggerMentionReplacementInput {
  text: string;
  mention: TriggerMentionRange;
  emitText: string;
}

export function applyTriggerMentionReplacement(input: ApplyTriggerMentionReplacementInput): string {
  const before = input.text.slice(0, input.mention.start);
  const after = input.text.slice(input.mention.end);
  const replacement = `${before}${input.emitText}${after}`;
  return input.mention.end === input.text.length ? `${replacement} ` : replacement;
}

// `$` agents, workspaces, projects, profiles and models

export interface AgentMentionEntry {
  kind: "agent" | "workspace" | "project" | "profile" | "model" | "skill" | "plugin";
  id: string;
  label: string;
  /** Second line in the menu: where the agent runs, or the project folder. */
  description: string;
  /** Plain text sent to the agent when this entry is picked. */
  emitText: string;
  /** Agent, profile or model provider, for its brand icon. */
  provider?: string;
  /** Provider name, the tag on a model row. */
  providerLabel?: string;
  /** Model a profile or model entry stands for; matches by name like the label. */
  modelId?: string;
  profileIcon?: string;
  profileColor?: string;
  /** Project an agent runs in, for the icon on its row. The picked pill does not carry it. */
  agentProject?: { name: string; rootPath: string };
  /** Project folder, for the project icon on project and workspace entries. */
  projectRootPath?: string;
  /** A workspace's details without the project name, which every row inside a project repeats. */
  detailsInProject?: string;
  /** Owning project of a project or workspace entry. */
  projectId?: string;
  /** `paseo` in `$paseo/`, the token that opens a project's workspaces. */
  projectSlug?: string;
  /** Open workspaces in this project; more than one makes picking the project open them. */
  workspaceCount?: number;
  isRunning?: boolean;
  /** Latest activity, in ms: how recently this agent, workspace or project was used. */
  lastActivityAt?: number;
  /** Decayed usage score of a skill, shared with the `/` menu; higher ranks first. */
  pickScore?: number;
  /** Replaces the icon the entry's kind draws, on its row and on the pill it inserts. */
  customIcon?: ComposerBadgeIcon;
  /** What the row's name reads instead of `label`; `label` stays the pill's and the pick's key. */
  displayLabel?: string;
  /** Tag after the name; replaces the kind's own (a model's provider, "Running"). */
  tag?: string;
  trailingText?: string;
  /** Section heading of a plugin source's rows. */
  sectionTitle?: string;
  /** Extra words the query matches like the name. */
  keywords?: readonly string[];
  /** A plugin row listed while the query is empty. */
  showOnEmpty?: boolean;
  /** Moves the row up or down among equals. */
  scoreBoost?: number;
  /** Label of the pill a plugin row inserts, when it differs from the row's. */
  badgeLabel?: string;
  /** A plugin row that acts instead of inserting a pill. */
  onSelect?: () => void | Promise<void>;
}

export interface MentionableAgent {
  id: string;
  title: string | null;
  provider: string;
  status: string;
  workspaceId?: string;
  archivedAt?: Date | null;
  background?: boolean;
  lastActivityAt: Date;
}

export interface MentionableWorkspace {
  id: string;
  name: string;
  title?: string | null;
  /** Null when the workspace belongs to no project. */
  projectId: string | null;
  workspaceDirectory: string;
  background?: boolean;
  archivingAt?: string | null;
  gitRuntime?: { currentBranch?: string | null } | null;
  activityAt?: Date | null;
  lastUserMessageAt?: Date | null;
}

export interface MentionableProject {
  projectId: string;
  projectDisplayName: string;
  projectCustomName: string | null;
  projectRootPath: string;
}

/**
 * Finds the `$query` token that ends at the cursor, such as `$paseo` or `$fix login`.
 * The `$` must start a word and be followed by a letter, so `$5` and `a$b` never open a menu.
 * The query runs on across spaces to the cursor, never across a line and never past 80
 * characters; the menu decides whether anything still matches. A bare `$` opens too, to list the latest agents and every project.
 */
export function findActiveAgentMention(input: {
  text: string;
  cursorIndex: number;
}): TriggerMentionRange | null {
  const end = Math.max(0, Math.min(input.cursorIndex, input.text.length));
  const beforeCursor = input.text.slice(0, end);
  const start = beforeCursor.lastIndexOf("$");
  if (start < 0) return null;
  if (start > 0 && !/\s/.test(input.text[start - 1])) return null;
  const query = beforeCursor.slice(start + 1);
  if (query.length > 0 && !STARTS_WITH_LETTER.test(query)) return null;
  if (query.length > MAX_AGENT_MENTION_QUERY_LENGTH || INVALID_QUERY_CHARS.test(query)) return null;
  return { start, end, query };
}

function projectName(project: MentionableProject): string {
  return project.projectCustomName?.trim() || project.projectDisplayName;
}

function workspaceName(workspace: MentionableWorkspace): string {
  return workspace.title?.trim() || workspace.name;
}

/*
 * The badges the `$` menu inserts, for adding a workspace, project or agent from outside it. The
 * caller adds the host's `serverId`, which the project icon needs.
 */

/** `[[workspace:/Users/me/.paseo/worktrees/…|feat/login]]`: the checkout to work in. */
export function workspaceMentionBadge(
  workspace: MentionableWorkspace,
  project: MentionableProject | undefined,
): ComposerBadgeSpec {
  const label = workspaceName(workspace);
  return {
    kind: "workspace",
    label,
    text: formatMentionTag("workspace", workspace.workspaceDirectory, label),
    projectRootPath: project?.projectRootPath ?? workspace.workspaceDirectory,
  };
}

/** `[[project:/Users/me/projects/paseo|paseo]]` */
export function projectMentionBadge(project: MentionableProject): ComposerBadgeSpec {
  const label = projectName(project);
  return {
    kind: "project",
    label,
    text: formatMentionTag("project", project.projectRootPath, label),
    projectRootPath: project.projectRootPath,
  };
}

/** `[[agent:3c0d8390-…|Fix login]]`: the id lets the receiving agent message it through Paseo. */
export function agentMentionBadge(
  agent: Pick<MentionableAgent, "id" | "title" | "provider">,
  untitledAgentLabel: string,
): ComposerBadgeSpec {
  const label = agentLabel(agent, untitledAgentLabel);
  return {
    kind: "agent",
    label,
    text: formatMentionTag("agent", agent.id, label),
    provider: agent.provider,
  };
}

const IMAGE_BADGE_EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/heif": ".heif",
};

/** Readable filename shown on an inline pasted-image badge. */
export function resolveImageBadgeLabel(image: {
  fileName?: string | null;
  mimeType?: string | null;
}): string {
  const existing = image.fileName?.trim();
  if (existing) {
    const base = existing.split(/[\\/]/).pop()?.trim();
    if (base) return sanitizeMentionTagName(base);
  }
  const ext = image.mimeType
    ? (IMAGE_BADGE_EXTENSION_BY_MIME[image.mimeType.toLowerCase()] ?? "")
    : "";
  return `image${ext}`;
}

/** `[[image:<attachmentId>|cleanshot2025-xx.jpg]]`: inline reference to an attached image. */
export function imageAttachmentBadge(image: {
  id: string;
  fileName?: string | null;
  mimeType?: string | null;
}): ComposerBadgeSpec {
  const label = resolveImageBadgeLabel(image);
  return {
    kind: "image",
    label,
    text: formatMentionTag("image", image.id, label),
  };
}

/** Removes inline `[[image:<id>|...]]` tags pointing at a removed attachment. */
export function removeImageAttachmentMentions(text: string, attachmentId: string): string {
  const segments = splitMentionTags(text);
  let changed = false;
  let result = "";
  let skipLeadingSpace = false;

  for (const segment of segments) {
    if (segment.type === "tag" && segment.kind === "image" && segment.ref === attachmentId) {
      changed = true;
      // Collapse one surrounding space so removing a middle badge does not leave a double space.
      skipLeadingSpace = true;
      continue;
    }
    let chunk = segment.type === "text" ? segment.text : segment.raw;
    if (skipLeadingSpace) {
      skipLeadingSpace = false;
      if (chunk.startsWith(" ")) {
        chunk = chunk.slice(1);
      } else if (result.endsWith(" ") && (chunk.length === 0 || /^[\n.,;:!?)]/.test(chunk))) {
        result = result.slice(0, -1);
      }
    }
    result += chunk;
  }

  if (skipLeadingSpace && result.endsWith(" ")) {
    result = result.slice(0, -1);
  }

  return changed ? result : text;
}

function agentLabel(agent: Pick<MentionableAgent, "title">, untitledAgentLabel: string): string {
  return agent.title?.trim() || untitledAgentLabel;
}

/** The project folder's name, lowercased with spaces as dashes: what goes before the `/`. */
export function projectMentionSlug(rootPath: string): string {
  const base =
    rootPath
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .pop() ?? rootPath;
  return base.trim().toLowerCase().replace(/\s+/g, "-");
}

/** The checked-out branch, unless the row already shows it as the workspace's name. */
function distinctBranch(workspace: MentionableWorkspace): string | null {
  const branch = workspace.gitRuntime?.currentBranch?.trim();
  if (!branch || branch === "HEAD" || branch === workspaceName(workspace)) return null;
  return branch;
}

function isListedWorkspace(workspace: MentionableWorkspace): boolean {
  return !workspace.background && !workspace.archivingAt;
}

interface BuildAgentMentionEntriesInput {
  agents: Iterable<MentionableAgent>;
  workspaces: ReadonlyMap<string, MentionableWorkspace>;
  projects: ReadonlyMap<string, MentionableProject>;
  currentAgentId: string;
  untitledAgentLabel: string;
}

function joinParts(parts: ReadonlyArray<string | null>): string {
  return parts.filter((part): part is string => Boolean(part)).join(" · ");
}

function buildAgentEntries(
  input: BuildAgentMentionEntriesInput,
  agents: readonly MentionableAgent[],
): AgentMentionEntry[] {
  const entries: AgentMentionEntry[] = [];
  for (const agent of agents) {
    if (agent.id === input.currentAgentId || agent.archivedAt || agent.background) continue;
    const label = agentLabel(agent, input.untitledAgentLabel);
    const workspace = agent.workspaceId ? input.workspaces.get(agent.workspaceId) : undefined;
    const project = workspace?.projectId ? input.projects.get(workspace.projectId) : undefined;
    entries.push({
      kind: "agent",
      id: `agent:${agent.id}`,
      label,
      description: joinParts([
        workspace ? workspaceName(workspace) : null,
        workspace ? distinctBranch(workspace) : null,
        project ? projectName(project) : null,
      ]),
      emitText: agentMentionBadge(agent, input.untitledAgentLabel).text,
      provider: agent.provider,
      agentProject: project
        ? { name: projectName(project), rootPath: project.projectRootPath }
        : undefined,
      isRunning: agent.status === "running",
      lastActivityAt: agent.lastActivityAt.getTime(),
    });
  }
  return entries;
}

function buildWorkspaceEntries(
  input: BuildAgentMentionEntriesInput,
  agents: readonly MentionableAgent[],
): AgentMentionEntry[] {
  const agentActivity = new Map<string, number>();
  for (const agent of agents) {
    if (!agent.workspaceId || agent.archivedAt || agent.background) continue;
    const at = agent.lastActivityAt.getTime();
    agentActivity.set(agent.workspaceId, Math.max(agentActivity.get(agent.workspaceId) ?? 0, at));
  }
  const entries: AgentMentionEntry[] = [];
  for (const workspace of input.workspaces.values()) {
    if (!isListedWorkspace(workspace)) continue;
    const project = workspace.projectId ? input.projects.get(workspace.projectId) : undefined;
    const name = workspaceName(workspace);
    const branch = distinctBranch(workspace);
    const directory = shortenPath(workspace.workspaceDirectory);
    entries.push({
      kind: "workspace",
      id: `workspace:${workspace.id}`,
      label: name,
      description: joinParts([project ? projectName(project) : null, branch, directory]),
      emitText: workspaceMentionBadge(workspace, project).text,
      detailsInProject: joinParts([branch, directory]),
      projectRootPath: project?.projectRootPath ?? workspace.workspaceDirectory,
      projectId: workspace.projectId ?? undefined,
      lastActivityAt: Math.max(
        workspace.activityAt?.getTime() ?? 0,
        workspace.lastUserMessageAt?.getTime() ?? 0,
        agentActivity.get(workspace.id) ?? 0,
      ),
    });
  }
  return entries;
}

function buildProjectEntries(
  input: BuildAgentMentionEntriesInput,
  workspaceEntries: readonly AgentMentionEntry[],
): AgentMentionEntry[] {
  const workspaceCounts = new Map<string, number>();
  const activity = new Map<string, number>();
  for (const workspace of workspaceEntries) {
    if (!workspace.projectId) continue;
    workspaceCounts.set(workspace.projectId, (workspaceCounts.get(workspace.projectId) ?? 0) + 1);
    activity.set(
      workspace.projectId,
      Math.max(activity.get(workspace.projectId) ?? 0, workspace.lastActivityAt ?? 0),
    );
  }
  return [...input.projects.values()].map((project) => {
    const name = projectName(project);
    return {
      kind: "project",
      id: `project:${project.projectId}`,
      label: name,
      description: shortenPath(project.projectRootPath),
      emitText: projectMentionBadge(project).text,
      projectRootPath: project.projectRootPath,
      projectId: project.projectId,
      projectSlug: projectMentionSlug(project.projectRootPath),
      workspaceCount: workspaceCounts.get(project.projectId) ?? 0,
      lastActivityAt: activity.get(project.projectId),
    };
  });
}

export function buildAgentMentionEntries(
  input: BuildAgentMentionEntriesInput,
): AgentMentionEntry[] {
  const agents = [...input.agents];
  const workspaceEntries = buildWorkspaceEntries(input, agents);
  return [
    ...buildAgentEntries(input, agents),
    ...workspaceEntries,
    ...buildProjectEntries(input, workspaceEntries),
  ];
}

/** Matches the model picker's profile rows: `Claude · Opus 5.5`. */
function describeProfileEntry(
  profile: AgentProfile,
  providerLabel: string,
  snapshotList: readonly ProviderSnapshotEntry[] | undefined,
): string {
  const modelId = profile.model?.trim();
  if (!modelId) return providerLabel;
  const snapshot = snapshotList?.find((entry) => entry.provider === profile.provider);
  const modelLabel = snapshot?.models?.find((model) => model.id === modelId)?.label ?? modelId;
  return `${providerLabel} · ${modelLabel}`;
}

/** Every selectable model across the host's providers, plus the saved agent profiles. */
export function buildProfileAndModelEntries(input: {
  snapshotEntries: readonly ProviderSnapshotEntry[] | undefined;
  profiles: readonly AgentProfile[] | null;
}): AgentMentionEntry[] {
  const entries: AgentMentionEntry[] = [];
  const snapshotList = input.snapshotEntries ? [...input.snapshotEntries] : undefined;

  for (const profile of input.profiles ?? []) {
    const providerLabel = resolveProviderLabel(profile.provider, snapshotList);
    entries.push({
      kind: "profile",
      id: `profile:${profile.id}`,
      label: profile.name,
      provider: profile.provider,
      providerLabel,
      modelId: profile.model ?? undefined,
      description: describeProfileEntry(profile, providerLabel, snapshotList),
      // `[[profile:<id>|Opus 5.5 Medium]]`: the id resolves through Paseo's profile list.
      emitText: formatMentionTag("profile", profile.id, profile.name),
      profileIcon: profile.icon ?? undefined,
      profileColor: profile.color ?? undefined,
    });
  }

  for (const snapshot of input.snapshotEntries ?? []) {
    const selectableModels = filterSelectableModels(snapshot.models ?? null);
    if (!selectableModels || selectableModels.length === 0) continue;
    const providerLabel = snapshot.label ?? snapshot.provider;
    for (const model of selectableModels) {
      entries.push({
        kind: "model",
        id: `model:${snapshot.provider}:${model.id}`,
        label: model.label || model.id,
        provider: snapshot.provider,
        providerLabel,
        modelId: model.id,
        // The row tag already names the provider; show the id only when the label hides it.
        description: model.label && model.label !== model.id ? model.id : "",
        // `[[model:codex/gpt-5.4|GPT-5.4]]`
        emitText: formatMentionTag(
          "model",
          `${snapshot.provider}/${model.id.trim()}`,
          model.label || model.id,
        ),
      });
    }
  }

  return entries;
}

/** Skills are agent commands that are skills; `/` lists them too, and both menus share picks. */
export function buildSkillMentionEntries(input: {
  commands: readonly { name: string; description: string; kind?: string }[];
  pickScores: Readonly<Record<string, number>>;
}): AgentMentionEntry[] {
  return input.commands
    .filter((command) => command.kind === "skill")
    .map((command) => ({
      kind: "skill",
      id: `skill:${command.name}`,
      label: command.name,
      description: command.description,
      emitText: `/${command.name}`,
      pickScore: input.pickScores[command.name] ?? 0,
    }));
}

const EMPTY_QUERY_AGENT_LIMIT = 8;

/** Hundreds of agents can be open across workspaces; the menu shows the best matches. */
const MAX_AGENT_MENTION_OPTIONS = 100;

/** The kinds in the order the menu prefers them, the one nearest the composer first. */
const KIND_PREFERENCE: readonly AgentMentionEntry["kind"][] = [
  "profile",
  "model",
  "skill",
  "agent",
  "workspace",
  "project",
  "plugin",
];

/** With nothing typed the menu lists these kinds only; workspaces and the dozens of models wait. */
const KINDS_WITHOUT_QUERY: ReadonlySet<AgentMentionEntry["kind"]> = new Set([
  "profile",
  "skill",
  "agent",
  "project",
  "plugin",
]);

/** Latest activity first, skills by decayed usage; the label settles ties so the order is stable. */
function compareDefault(a: AgentMentionEntry, b: AgentMentionEntry): number {
  const boost = (b.scoreBoost ?? 0) - (a.scoreBoost ?? 0);
  if (boost !== 0) return boost;
  if (a.kind === "skill" && b.kind === "skill") {
    const usage = (b.pickScore ?? 0) - (a.pickScore ?? 0);
    if (usage !== 0) return usage;
    return a.label.localeCompare(b.label);
  }
  const recency = (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0);
  if (recency !== 0) return recency;
  return a.label.localeCompare(b.label);
}

/** What a typed query must hit for a name match: a model also answers to its id. */
function nameFieldsOf(entry: AgentMentionEntry): string[] {
  const fields = entry.modelId ? [entry.label, entry.modelId] : [entry.label];
  if (entry.displayLabel) fields.push(entry.displayLabel);
  return entry.keywords ? [...fields, ...entry.keywords] : fields;
}

/** Matches outside the name: the details, and for profiles and models the provider and tag text. */
function detailFieldsOf(entry: AgentMentionEntry): string[] {
  if (entry.kind === "workspace") return [];
  if (entry.kind !== "profile" && entry.kind !== "model") return [entry.description];
  const fields = [entry.description, entry.providerLabel, entry.provider, entry.emitText];
  if (entry.modelId) fields.push(`${entry.provider}/${entry.modelId}`);
  return fields.filter((field): field is string => Boolean(field));
}

/** A multi-word query reads like the name does: its words appear in it in that order. */
function wordsInOrder(query: string, fields: string[]): boolean {
  const words = query.split(/\s+/).filter(Boolean).map(compactSearchText);
  if (words.length < 2) return true;
  return fields.some((field) => {
    const name = compactSearchText(field);
    let from = 0;
    return words.every((word) => {
      const at = name.indexOf(word, from);
      from = at + word.length;
      return at >= 0;
    });
  });
}

/**
 * Name matches rank above matches that only hit the second line: `$b` should find `blog`
 * before agents whose workspace happens to be called "Bot". Within those, a better match tier
 * leads whatever the kind, then the kind preference decides between equal tiers.
 */
function rankByQuery(
  entries: readonly AgentMentionEntry[],
  query: string,
  secondaryFieldsOf: (entry: AgentMentionEntry) => string[],
): AgentMentionEntry[] {
  const scored: Array<{ entry: AgentMentionEntry; tier: number; score: MatchScore }> = [];
  for (const entry of entries) {
    const nameFields = nameFieldsOf(entry);
    const labelScore = wordsInOrder(query, nameFields) ? scoreFields(query, nameFields) : null;
    if (labelScore) {
      scored.push({ entry, tier: 0, score: labelScore });
      continue;
    }
    const secondaryScore = scoreFields(query, secondaryFieldsOf(entry));
    if (secondaryScore) scored.push({ entry, tier: 1, score: secondaryScore });
  }
  scored.sort(
    (a, b) =>
      a.tier - b.tier ||
      a.score.tier - b.score.tier ||
      (b.entry.scoreBoost ?? 0) - (a.entry.scoreBoost ?? 0) ||
      KIND_PREFERENCE.indexOf(a.entry.kind) - KIND_PREFERENCE.indexOf(b.entry.kind) ||
      compareMatchScores(a.score, b.score) ||
      compareDefault(a.entry, b.entry),
  );
  return scored.map((item) => item.entry);
}

export interface AgentMentionScope {
  /** Projects named before the `/`; their workspaces fill the menu. */
  projectIds: ReadonlySet<string>;
  workspaceQuery: string;
}

/** `paseo/feat` scopes the menu to the workspaces of the project folder named `paseo`. */
export function resolveAgentMentionScope(
  entries: readonly AgentMentionEntry[],
  query: string,
): AgentMentionScope | null {
  const slash = query.indexOf("/");
  if (slash < 0) return null;
  const slug = query.slice(0, slash).toLowerCase();
  const projectIds = new Set(
    entries
      .filter((entry) => entry.kind === "project" && entry.projectSlug === slug)
      .map((entry) => entry.projectId)
      .filter((id): id is string => Boolean(id)),
  );
  if (projectIds.size === 0) return null;
  return {
    projectIds,
    workspaceQuery: query
      .slice(slash + 1)
      .trim()
      .toLowerCase(),
  };
}

/** Picking this entry opens its workspaces instead of inserting it. */
export function opensProjectWorkspaces(entry: AgentMentionEntry, query: string): boolean {
  return entry.kind === "project" && (entry.workspaceCount ?? 0) > 1 && !query.includes("/");
}

function mentionGroupKey(entry: AgentMentionEntry): string {
  return entry.kind === "plugin" ? `plugin:${entry.sectionTitle ?? ""}` : entry.kind;
}

/**
 * The best 100 entries, grouped by section in the order each group first appears, so the best
 * entry stays first and the menu can head each group without interleaving plugin sections.
 */
export function filterAndRankAgentMentionEntries(
  entries: readonly AgentMentionEntry[],
  query: string,
): AgentMentionEntry[] {
  const best = rankAgentMentionEntries(entries, query).slice(0, MAX_AGENT_MENTION_OPTIONS);
  const groups = new Set(best.map(mentionGroupKey));
  return [...groups].flatMap((group) => best.filter((entry) => mentionGroupKey(entry) === group));
}

/**
 * Top level: with nothing typed, every profile, the latest agents and every project; with a
 * query, everything that matches, workspaces and models included.
 * Scoped (`paseo/…`): that project's workspaces by latest activity, then the whole project.
 */
function rankAgentMentionEntries(
  entries: readonly AgentMentionEntry[],
  query: string,
): AgentMentionEntry[] {
  const scope = resolveAgentMentionScope(entries, query);
  if (scope) {
    const inScope = (entry: AgentMentionEntry) =>
      entry.projectId !== undefined && scope.projectIds.has(entry.projectId);
    const workspaces = entries.filter((entry) => entry.kind === "workspace" && inScope(entry));
    const projects = entries.filter((entry) => entry.kind === "project" && inScope(entry));
    const rankedWorkspaces =
      scope.workspaceQuery.length === 0
        ? [...workspaces].sort(compareDefault)
        : rankByQuery(workspaces, scope.workspaceQuery, () => []);
    return [...rankedWorkspaces, ...projects];
  }

  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return KIND_PREFERENCE.filter((kind) => KINDS_WITHOUT_QUERY.has(kind)).flatMap((kind) => {
      const ofKind = entries
        .filter((entry) => entry.kind === kind && (kind !== "plugin" || entry.showOnEmpty))
        .sort(compareDefault);
      // A busy host has dozens of agents; the latest few lead.
      return kind === "agent" || kind === "skill"
        ? ofKind.slice(0, EMPTY_QUERY_AGENT_LIMIT)
        : ofKind;
    });
  }
  // Workspaces match on their own name only: every "main" lists its project in the description.
  // Past the first space only names count, so prose like `$paseo is great` lists nothing.
  return rankByQuery(entries, normalizedQuery, /\s/.test(query) ? () => [] : detailFieldsOf);
}
