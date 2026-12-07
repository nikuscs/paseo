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
 * Inline tags in the composer: `/skill`, `#model`, `$agent`, `$project/workspace`, `@file`.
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
  | "directory";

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
}

export interface ComposerTextRange {
  start: number;
  end: number;
}

/** Hover text for a badge: what it points at (id, folder, model or path), without the wrapper. */
export function formatBadgeTooltip(text: string): string {
  const tag = /^\[\[[a-z]+:([^|\]]+)\|[^\]]*\]\]$/.exec(text);
  if (tag) return tag[1];
  const quoted = text.length >= 2 && text.startsWith('"') && text.endsWith('"');
  return quoted ? text.slice(1, -1) : text;
}

// Triggers and search

export interface TriggerMentionRange {
  start: number;
  end: number;
  query: string;
}

const INVALID_QUERY_CHARS = /[\s"'<>#$]/;
const STARTS_WITH_LETTER = /^\p{L}/u;

/**
 * Finds a `<trigger>query` token that ends at the cursor, such as `#opus` or `$paseo`.
 * The trigger must start a word and be followed by a letter, so `#123`, `# heading`,
 * `$5` and `a$b` never open a menu. The query ends at the first space. `allowEmptyQuery`
 * also opens on the bare trigger, for menus worth browsing before typing.
 */
function findActiveTriggerMention(input: {
  text: string;
  cursorIndex: number;
  trigger: string;
  allowEmptyQuery?: boolean;
}): TriggerMentionRange | null {
  const clampedCursor = Math.max(0, Math.min(input.cursorIndex, input.text.length));
  const beforeCursor = input.text.slice(0, clampedCursor);

  for (
    let index = beforeCursor.lastIndexOf(input.trigger);
    index >= 0;
    index = index === 0 ? -1 : beforeCursor.lastIndexOf(input.trigger, index - 1)
  ) {
    const previousCharacter = index > 0 ? input.text[index - 1] : "";
    if (previousCharacter && !/\s/.test(previousCharacter)) continue;

    const query = beforeCursor.slice(index + input.trigger.length);
    const isBareTrigger = query.length === 0 && input.allowEmptyQuery === true;
    if (!isBareTrigger && !STARTS_WITH_LETTER.test(query)) continue;
    if (INVALID_QUERY_CHARS.test(query)) continue;

    return { start: index, end: clampedCursor, query };
  }

  return null;
}

function compactSearchText(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * The query ends at the first space, so `opus5.5med` has to reach "Opus 5.5 Medium": compare
 * with spaces and punctuation dropped. Only fields that contain the whole compacted query
 * count; a letter-by-letter match across a long title is noise.
 */
function scoreFields(query: string, fields: string[]): MatchScore | null {
  const direct = scoreTextFields(query, fields);
  if (direct) return direct;
  const compactQuery = compactSearchText(query);
  if (compactQuery.length === 0) return null;
  const containing = fields.map(compactSearchText).filter((field) => field.includes(compactQuery));
  return containing.length > 0 ? scoreTextFields(compactQuery, containing) : null;
}

// The `[[kind:ref|name]]` tag

/** Kinds sent as `[[kind:ref|name]]`. Skills stay `/name` and files stay quoted paths. */
export type MentionTagKind = "agent" | "workspace" | "project" | "model" | "profile";

const MENTION_TAG_KINDS: readonly MentionTagKind[] = [
  "agent",
  "workspace",
  "project",
  "model",
  "profile",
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
export function formatMentionTag(kind: MentionTagKind, ref: string, name: string): string {
  const safeName = name
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\|/g, "/")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")");
  return `[[${kind}:${encodeMentionRef(ref)}|${safeName}]]`;
}

const MENTION_TAG_PATTERN =
  /\[\[(agent|workspace|project|model|profile):([^|\]\n]+)\|([^\]\n]*)\]\]/g;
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
  const orderedTokens = [...(knownBadges?.keys() ?? [])]
    .filter((token) => token.length > 0)
    .sort((a, b) => b.length - a.length);
  if (!knownBadges || orderedTokens.length === 0) return [text];

  const firstCharacters = new Set(orderedTokens.map((token) => token.charAt(0)));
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

/**
 * Splits a sent message for the chat. A `/skill` counts at the very start, where agents run it,
 * known or not. Elsewhere a slash is as likely to be a path like `/tmp`, so only text the
 * composer knew as a badge (a picked skill, file or directory) becomes one.
 */
export function parseMentionSegments(
  text: string,
  knownBadges?: ReadonlyMap<string, ComposerBadgeSpec>,
): MentionSegment[] {
  const skill = LEADING_SKILL_PATTERN.exec(text);
  const rest = skill ? text.slice(skill[0].length) : text;
  const segments = splitMentionTags(rest).flatMap((segment): MentionSegment[] =>
    segment.type === "tag"
      ? [segment]
      : splitKnownBadges(segment.text, knownBadges).map((part) =>
          typeof part === "string"
            ? { type: "text", text: part }
            : { type: "badge", badge: part, raw: part.text },
        ),
  );
  return skill ? [{ type: "skill", name: skill[1], raw: skill[0] }, ...segments] : segments;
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

// `#` models and profiles

export interface ModelAutocompleteEntry {
  kind: "model" | "profile";
  id: string;
  label: string;
  provider: string;
  providerLabel: string;
  modelId?: string;
  description?: string;
  /** Self-describing plain text inserted when this option is picked. */
  emitText: string;
  isCurrentProvider?: boolean;
  profileIcon?: string;
  profileColor?: string;
}

interface ApplyTriggerMentionReplacementInput {
  text: string;
  mention: TriggerMentionRange;
  emitText: string;
}

/** Finds an active `#model` trigger at the cursor. */
export function findActiveModelMention(input: {
  text: string;
  cursorIndex: number;
}): TriggerMentionRange | null {
  return findActiveTriggerMention({ ...input, trigger: "#" });
}

export function applyTriggerMentionReplacement(input: ApplyTriggerMentionReplacementInput): string {
  const before = input.text.slice(0, input.mention.start);
  const after = input.text.slice(input.mention.end);
  const replacement = `${before}${input.emitText}${after}`;
  return input.mention.end === input.text.length ? `${replacement} ` : replacement;
}

function searchFieldsForModelEntry(entry: ModelAutocompleteEntry): string[] {
  const fields = [entry.label, entry.providerLabel, entry.provider, entry.emitText];
  if (entry.modelId) {
    fields.push(entry.modelId, `${entry.provider}/${entry.modelId}`);
  }
  if (entry.description) {
    fields.push(entry.description);
  }
  return fields;
}

function defaultEntryRank(entry: ModelAutocompleteEntry): number {
  if (entry.kind === "profile") return 0;
  if (entry.isCurrentProvider) return 1;
  return 2;
}

export function filterAndRankModelAutocompleteEntries(
  entries: readonly ModelAutocompleteEntry[],
  query: string,
): ModelAutocompleteEntry[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return [...entries].sort((a, b) => {
      const aRank = defaultEntryRank(a);
      const bRank = defaultEntryRank(b);
      if (aRank !== bRank) return aRank - bRank;
      const providerCmp = a.providerLabel.localeCompare(b.providerLabel);
      if (providerCmp !== 0) return providerCmp;
      return a.label.localeCompare(b.label);
    });
  }

  // Name and id matches rank above provider or description matches, so `#c` lists models
  // named "c…" before every Claude model.
  const scored: Array<{ entry: ModelAutocompleteEntry; tier: number; score: MatchScore }> = [];
  for (const entry of entries) {
    const nameFields = entry.modelId ? [entry.label, entry.modelId] : [entry.label];
    const nameScore = scoreFields(normalizedQuery, nameFields);
    if (nameScore) {
      scored.push({ entry, tier: 0, score: nameScore });
      continue;
    }
    const score = scoreFields(normalizedQuery, searchFieldsForModelEntry(entry));
    if (score) {
      scored.push({ entry, tier: 1, score });
    }
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    const scoreComparison = compareMatchScores(a.score, b.score);
    if (scoreComparison !== 0) return scoreComparison;
    if (a.entry.kind !== b.entry.kind) {
      return a.entry.kind === "profile" ? -1 : 1;
    }
    return a.entry.label.localeCompare(b.entry.label);
  });

  return scored.map((item) => item.entry);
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

/** Collects selectable models across every available host provider plus saved agent profiles. */
export function buildModelAutocompleteEntries(input: {
  snapshotEntries: readonly ProviderSnapshotEntry[] | undefined;
  profiles: readonly AgentProfile[] | null;
  currentProvider: string | undefined;
}): ModelAutocompleteEntry[] {
  const entries: ModelAutocompleteEntry[] = [];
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
      isCurrentProvider: profile.provider === input.currentProvider,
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
        description: model.label && model.label !== model.id ? model.id : undefined,
        // `[[model:codex/gpt-5.4|GPT-5.4]]`
        emitText: formatMentionTag(
          "model",
          `${snapshot.provider}/${model.id.trim()}`,
          model.label || model.id,
        ),
        isCurrentProvider: snapshot.provider === input.currentProvider,
      });
    }
  }

  return entries;
}

// `$` agents, workspaces and projects

export interface AgentMentionEntry {
  kind: "agent" | "workspace" | "project";
  id: string;
  label: string;
  /** Second line in the menu: where the agent runs, or the project folder. */
  description: string;
  /** Plain text sent to the agent when this entry is picked. */
  emitText: string;
  /** Agent provider, for its brand icon. */
  provider?: string;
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
  projectId: string;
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

/** Finds an active `$agent` or `$project` trigger at the cursor. */
export function findActiveAgentMention(input: {
  text: string;
  cursorIndex: number;
}): TriggerMentionRange | null {
  // A bare `$` lists the latest agents and every project.
  return findActiveTriggerMention({ ...input, trigger: "$", allowEmptyQuery: true });
}

function projectName(project: MentionableProject): string {
  return project.projectCustomName?.trim() || project.projectDisplayName;
}

function workspaceName(workspace: MentionableWorkspace): string {
  return workspace.title?.trim() || workspace.name;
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
    const label = agent.title?.trim() || input.untitledAgentLabel;
    const workspace = agent.workspaceId ? input.workspaces.get(agent.workspaceId) : undefined;
    const project = workspace ? input.projects.get(workspace.projectId) : undefined;
    entries.push({
      kind: "agent",
      id: `agent:${agent.id}`,
      label,
      description: joinParts([
        workspace ? workspaceName(workspace) : null,
        workspace ? distinctBranch(workspace) : null,
        project ? projectName(project) : null,
      ]),
      // `[[agent:3c0d8390-…|Fix login]]`: the id lets the receiving agent message it through Paseo.
      emitText: formatMentionTag("agent", agent.id, label),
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
    const project = input.projects.get(workspace.projectId);
    const name = workspaceName(workspace);
    const branch = distinctBranch(workspace);
    const directory = shortenPath(workspace.workspaceDirectory);
    entries.push({
      kind: "workspace",
      id: `workspace:${workspace.id}`,
      label: name,
      description: joinParts([project ? projectName(project) : null, branch, directory]),
      // `[[workspace:/Users/me/.paseo/worktrees/…|feat/login]]`: the checkout to work in.
      emitText: formatMentionTag("workspace", workspace.workspaceDirectory, name),
      detailsInProject: joinParts([branch, directory]),
      projectRootPath: project?.projectRootPath ?? workspace.workspaceDirectory,
      projectId: workspace.projectId,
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
      // `[[project:/Users/me/projects/paseo|paseo]]`
      emitText: formatMentionTag("project", project.projectRootPath, name),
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

const EMPTY_QUERY_AGENT_LIMIT = 8;

/** Hundreds of agents can be open across workspaces; the menu shows the best matches. */
const MAX_AGENT_MENTION_OPTIONS = 100;

/** Latest activity first; the label settles ties so the order is stable. */
function compareDefault(a: AgentMentionEntry, b: AgentMentionEntry): number {
  const recency = (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0);
  if (recency !== 0) return recency;
  return a.label.localeCompare(b.label);
}

/**
 * Name matches rank above matches that only hit the second line: `$b` should find `blog`
 * before agents whose workspace happens to be called "Bot".
 */
function rankByQuery(
  entries: readonly AgentMentionEntry[],
  query: string,
  secondaryFieldsOf: (entry: AgentMentionEntry) => string[],
): AgentMentionEntry[] {
  const scored: Array<{ entry: AgentMentionEntry; tier: number; score: MatchScore }> = [];
  for (const entry of entries) {
    const labelScore = scoreFields(query, [entry.label]);
    if (labelScore) {
      scored.push({ entry, tier: 0, score: labelScore });
      continue;
    }
    const secondaryScore = scoreFields(query, secondaryFieldsOf(entry));
    if (secondaryScore) scored.push({ entry, tier: 1, score: secondaryScore });
  }
  scored.sort(
    (a, b) =>
      a.tier - b.tier || compareMatchScores(a.score, b.score) || compareDefault(a.entry, b.entry),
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

/**
 * The best 100 entries, grouped by kind in the order each kind first appears, so the best entry
 * stays first and the menu can head each group.
 */
export function filterAndRankAgentMentionEntries(
  entries: readonly AgentMentionEntry[],
  query: string,
): AgentMentionEntry[] {
  const best = rankAgentMentionEntries(entries, query).slice(0, MAX_AGENT_MENTION_OPTIONS);
  const kinds = new Set(best.map((entry) => entry.kind));
  return [...kinds].flatMap((kind) => best.filter((entry) => entry.kind === kind));
}

/**
 * Top level: agents and projects, plus workspaces whose name matches what you typed.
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
    // A busy host has dozens of agents; the latest few lead and every project stays in reach.
    const agents = entries
      .filter((entry) => entry.kind === "agent")
      .sort(compareDefault)
      .slice(0, EMPTY_QUERY_AGENT_LIMIT);
    const projects = entries.filter((entry) => entry.kind === "project").sort(compareDefault);
    return [...agents, ...projects];
  }
  // Workspaces match on their own name only: every "main" lists its project in the description.
  return rankByQuery(entries, normalizedQuery, (entry) =>
    entry.kind === "workspace" ? [] : [entry.description],
  );
}
