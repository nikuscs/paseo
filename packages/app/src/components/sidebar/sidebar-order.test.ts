import { describe, expect, it } from "vitest";
import { i18n } from "@/i18n/i18next";
import type {
  SidebarProjectEntry,
  SidebarWorkspaceEntry,
  SidebarWorkspacePlacement,
} from "@/hooks/use-sidebar-workspaces-list";
import { sortSidebarProjects } from "@/hooks/sidebar-workspaces-view-model";
import { buildWorkspaceStructure } from "@/projects/workspace-structure";
import type { ProjectDescriptor, WorkspaceDescriptor } from "@/stores/session-store";
import type { ProjectSort } from "./sidebar-sort";
import {
  selectSidebarGroupVisibility,
  statusRowVisibilityPolicy,
} from "./sidebar-group-visibility";
import { isSidebarWorkspaceGroupCollapsed } from "./sidebar-labels";
import { buildSidebarProjection, type SidebarProjectionInput } from "./sidebar-projection";

/**
 * Every sort in every grouping, on seeded random workspaces with deliberate ties and missing
 * times. The order must not depend on the order the data arrived in, must not move when a
 * workspace is read, must survive Show less as a pure cap, and must be what the shortcuts walk.
 */

const SORTS: readonly ProjectSort[] = [
  "manual",
  "name",
  "activity",
  "created",
  "lastPrompt",
  "ownMessage",
];
const SEEDS = [1, 2, 3, 7, 42, 1234];
const STATUSES: readonly SidebarWorkspaceEntry["statusBucket"][] = [
  "done",
  "done",
  "attention",
  "attention",
  "needs_input",
  "failed",
  "running",
];

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/** A small pool of times, so ties happen; null stands for a time the host never sent. */
function pickTime(random: () => number, nullChance = 0.2): Date | null {
  if (random() < nullChance) return null;
  return new Date(Date.UTC(2026, 11, 1) + Math.floor(random() * 6) * 3_600_000);
}

function makeEntries(seed: number, count = 24): SidebarWorkspaceEntry[] {
  const random = rng(seed);
  const entries: SidebarWorkspaceEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    const serverId = random() < 0.5 ? "srv-a" : "srv-b";
    const projectViewKey = `project-${Math.floor(random() * 4)}`;
    const workspaceId = `ws-${index}`;
    entries.push({
      workspaceKey: `${serverId}:${workspaceId}`,
      serverId,
      workspaceId,
      projectViewKey,
      projectName: projectViewKey,
      projectKind: "git",
      workspaceKind: "worktree",
      // Repeated names, so the name sort has ties to break.
      name: `branch-${Math.floor(random() * 5)}`,
      workspaceDirectory: "",
      workspaceDirectoryLabel: "",
      title: null,
      currentBranch: null,
      statusBucket: STATUSES[Math.floor(random() * STATUSES.length)]!,
      statusEnteredAt: pickTime(random),
      waitingOn: 0,
      heartbeatCount: 0,
      activityAt: pickTime(random),
      lastUserMessageAt: pickTime(random),
      lastOwnMessageAt: pickTime(random, 0.4),
      createdAt: pickTime(random, 0.1),
      hasOpenAgents: random() < 0.7,
      archivingAt: null,
      diffStat: null,
      prHint: null,
      archiveHasUncommittedChanges: null,
      archiveUnpushedCommitCount: null,
      scripts: [],
      hasRunningScripts: false,
      labels: [],
    });
  }
  return entries;
}

function placementOf(entry: SidebarWorkspaceEntry): SidebarWorkspacePlacement {
  return {
    workspaceKey: entry.workspaceKey,
    serverId: entry.serverId,
    workspaceId: entry.workspaceId,
    projectViewKey: entry.projectViewKey,
    projectName: entry.projectName,
    projectKind: entry.projectKind,
    workspaceKind: entry.workspaceKind,
    name: entry.name,
  };
}

/** Projects in a fixed (manual) order, each holding its workspaces in a fixed (manual) order. */
function makeProjects(entries: readonly SidebarWorkspaceEntry[]): SidebarProjectEntry[] {
  const byProject = new Map<string, SidebarWorkspacePlacement[]>();
  for (const entry of [...entries].sort((a, b) => a.workspaceKey.localeCompare(b.workspaceKey))) {
    const viewKey = entry.projectViewKey;
    if (viewKey === null) continue;
    const list = byProject.get(viewKey) ?? [];
    list.push(placementOf(entry));
    byProject.set(viewKey, list);
  }
  return [...byProject.keys()].sort().map((viewKey) => ({
    viewKey,
    projectName: viewKey,
    projectKind: "git",
    iconWorkingDir: `/repo/${viewKey}`,
    hosts: [],
    workspaces: byProject.get(viewKey)!,
  }));
}

function manualIndex(projects: readonly SidebarProjectEntry[]): Map<string, number> {
  const index = new Map<string, number>();
  for (const project of projects) {
    for (const workspace of project.workspaces) index.set(workspace.workspaceKey, index.size);
  }
  return index;
}

function inboxInput(input: {
  entries: readonly SidebarWorkspaceEntry[];
  sort: ProjectSort;
  projects: readonly SidebarProjectEntry[];
  collapsedWorkspaceGroupKeys?: ReadonlySet<string>;
}): SidebarProjectionInput {
  const labelByKey = new Map(input.entries.map((entry) => [entry.workspaceKey, entry.name]));
  return {
    projects: [...input.projects],
    unownedWorkspaces: [],
    pinnedKeys: { pinnedWorkspaceKeys: [], pinnedAtByKey: {} },
    pinnedWorkspaceOrder: [],
    workspaceEntriesByKey: new Map(input.entries.map((entry) => [entry.workspaceKey, entry])),
    projectNamesByViewKey: new Map(input.projects.map((p) => [p.viewKey, p.projectName])),
    groupMode: "inbox",
    settleIdleProjects: false,
    workspaceSort: input.sort,
    workspaceSortSupported: true,
    workspacesCollapsed: false,
    recentlyDoneSince: null,
    inboxSortKeys: { sort: input.sort, labelByKey, manualIndexByKey: manualIndex(input.projects) },
    pinnedCollapsed: false,
    collapsedProjectKeys: new Set(),
    collapsedWorkspaceGroupKeys: input.collapsedWorkspaceGroupKeys ?? new Set(),
    t: i18n.t,
  };
}

function groupOrder(projection: ReturnType<typeof buildSidebarProjection>): string[][] {
  const order: string[][] = [];
  for (const group of projection.workspaceGroups) {
    const keys = [group.key];
    for (const row of group.rows) keys.push(row.workspaceKey);
    order.push(keys);
  }
  return order;
}

function isSubsequence(sub: readonly string[], full: readonly string[]): boolean {
  let cursor = 0;
  for (const key of full) if (key === sub[cursor]) cursor += 1;
  return cursor === sub.length;
}

function readAll(entries: readonly SidebarWorkspaceEntry[]): SidebarWorkspaceEntry[] {
  const read: SidebarWorkspaceEntry[] = [];
  for (const entry of entries) {
    // Reading clears attention: Ready to review becomes Done and nothing else changes.
    read.push(
      entry.statusBucket === "attention"
        ? Object.assign({}, entry, { statusBucket: "done" as const })
        : entry,
    );
  }
  return read;
}

function keysOf(rows: readonly SidebarWorkspaceEntry[]): string[] {
  return rows.map((row) => row.workspaceKey);
}

/** Show less for one group with one open row: a capped, in-order slice that keeps what matters. */
function cappedKeys(
  rows: readonly SidebarWorkspaceEntry[],
  open: SidebarWorkspaceEntry | null,
  capsUnreadAsDone: boolean,
): string[] {
  const selection = open ? { serverId: open.serverId, workspaceId: open.workspaceId } : null;
  return keysOf(
    selectSidebarGroupVisibility({
      items: rows,
      expanded: false,
      collapsed: false,
      policy: statusRowVisibilityPolicy(capsUnreadAsDone),
      selection,
    }).visibleItems,
  );
}

function expectShowLessCaps(
  rows: readonly SidebarWorkspaceEntry[],
  open: SidebarWorkspaceEntry | null,
  capsUnreadAsDone: boolean,
): void {
  const policy = statusRowVisibilityPolicy(capsUnreadAsDone);
  const selection = open ? { serverId: open.serverId, workspaceId: open.workspaceId } : null;
  const full = keysOf(rows);
  const capped = selectSidebarGroupVisibility({
    items: rows,
    expanded: false,
    collapsed: false,
    policy,
    selection,
  });
  expect(capped.leadingItem).toBeNull();
  const shown = keysOf(capped.visibleItems);
  expect(isSubsequence(shown, full)).toBe(true);
  if (open) expect(shown).toContain(open.workspaceKey);
  // What needs you is never hidden behind Show more.
  const needsYou = keysOf(
    rows.filter((row) => policy.kind === "workspaces" && policy.getStatusBucket(row) !== "done"),
  );
  expect(needsYou.filter((key) => !shown.includes(key))).toEqual([]);
  const expanded = selectSidebarGroupVisibility({
    items: rows,
    expanded: true,
    collapsed: false,
    policy,
    selection,
  });
  expect(keysOf(expanded.visibleItems)).toEqual(full);
}

/** The rows of every group that is open, in render order, as shortcut targets. */
function renderedTargets(
  projection: ReturnType<typeof buildSidebarProjection>,
  toggled: ReadonlySet<string>,
): Array<{ serverId: string; workspaceId: string }> {
  const targets: Array<{ serverId: string; workspaceId: string }> = [];
  for (const group of projection.workspaceGroups) {
    if (isSidebarWorkspaceGroupCollapsed(group, toggled)) continue;
    for (const row of group.rows) {
      targets.push({ serverId: row.serverId, workspaceId: row.workspaceId });
    }
  }
  return targets;
}

const CASES = SORTS.flatMap((sort) => SEEDS.map((seed) => ({ sort, seed })));

describe("inbox order", () => {
  it.each(CASES)("does not depend on arrival order ($sort, seed $seed)", ({ sort, seed }) => {
    const entries = makeEntries(seed);
    const projects = makeProjects(entries);
    const expected = groupOrder(buildSidebarProjection(inboxInput({ entries, sort, projects })));
    for (let round = 0; round < 5; round += 1) {
      const arrival = shuffled(entries, rng(seed * 100 + round));
      const projection = buildSidebarProjection(inboxInput({ entries: arrival, sort, projects }));
      expect(groupOrder(projection)).toEqual(expected);
    }
  });

  it.each(CASES)("never moves a row when it is read ($sort, seed $seed)", ({ sort, seed }) => {
    const entries = makeEntries(seed);
    const projects = makeProjects(entries);
    const before = groupOrder(buildSidebarProjection(inboxInput({ entries, sort, projects })));
    const after = groupOrder(
      buildSidebarProjection(inboxInput({ entries: readAll(entries), sort, projects })),
    );
    expect(after).toEqual(before);
  });

  it.each(CASES)(
    "never hides a row on Show less when it is read ($sort, seed $seed)",
    ({ sort, seed }) => {
      const entries = makeEntries(seed, 40);
      const projects = makeProjects(entries);
      const before = buildSidebarProjection(inboxInput({ entries, sort, projects }));
      const after = buildSidebarProjection(
        inboxInput({ entries: readAll(entries), sort, projects }),
      );
      for (const [index, group] of before.workspaceGroups.entries()) {
        const readGroup = after.workspaceGroups[index]!;
        const blind = group.capsUnreadAsDone === true;
        expect(cappedKeys(readGroup.rows, null, blind)).toEqual(
          cappedKeys(group.rows, null, blind),
        );
      }
    },
  );

  it.each(CASES)("only caps rows on Show less ($sort, seed $seed)", ({ sort, seed }) => {
    const entries = makeEntries(seed, 40);
    const projects = makeProjects(entries);
    const projection = buildSidebarProjection(inboxInput({ entries, sort, projects }));
    for (const group of projection.workspaceGroups) {
      const blind = group.capsUnreadAsDone === true;
      expectShowLessCaps(group.rows, null, blind);
      for (const open of group.rows) expectShowLessCaps(group.rows, open, blind);
    }
  });

  it.each(CASES)("numbers shortcuts in render order ($sort, seed $seed)", ({ sort, seed }) => {
    const entries = makeEntries(seed);
    const projects = makeProjects(entries);
    // Working and Settled start folded, so the second key set opens them.
    for (const toggled of [new Set<string>(), new Set(["inbox:running", "inbox:settled"])]) {
      const projection = buildSidebarProjection(
        inboxInput({ entries, sort, projects, collapsedWorkspaceGroupKeys: toggled }),
      );
      expect(projection.shortcutModel.shortcutTargets).toEqual(
        renderedTargets(projection, toggled),
      );
    }
  });
});

function projectOrder(projects: readonly SidebarProjectEntry[]): string[][] {
  const order: string[][] = [];
  for (const project of projects) {
    const keys = [project.viewKey];
    for (const workspace of project.workspaces) keys.push(workspace.workspaceKey);
    order.push(keys);
  }
  return order;
}

function timeMap(
  entries: readonly SidebarWorkspaceEntry[],
  timeOf: (entry: SidebarWorkspaceEntry) => Date | null | undefined,
): Map<string, number> {
  const times = new Map<string, number>();
  for (const entry of entries) times.set(entry.workspaceKey, timeOf(entry)?.getTime() ?? 0);
  return times;
}

const MODEL_CASES = (["manual", "name", "activity", "ownMessage"] as const).flatMap((sort) =>
  SEEDS.map((seed) => ({ sort, seed })),
);

describe("project mode order", () => {
  it.each(MODEL_CASES)("sorts the same every time ($sort, seed $seed)", ({ sort, seed }) => {
    const entries = makeEntries(seed);
    const projects = makeProjects(entries);
    const input = {
      projects,
      workspaceSort: sort,
      labelByKey: new Map(entries.map((entry) => [entry.workspaceKey, entry.name])),
      timeByKey: timeMap(entries, (entry) =>
        sort === "ownMessage" ? (entry.lastOwnMessageAt ?? entry.createdAt) : entry.activityAt,
      ),
    };
    const first = projectOrder(sortSidebarProjects(input));
    expect(projectOrder(sortSidebarProjects(input))).toEqual(first);
    // Every workspace is still there exactly once.
    const placed = first.flatMap((row) => row.slice(1)).sort();
    expect(placed).toEqual(keysOf(entries).sort());
  });

  it("leaves projects in their order for Last prompt and Created", () => {
    const entries = makeEntries(3);
    const projects = makeProjects(entries);
    for (const sort of ["lastPrompt", "created"] as const) {
      const sorted = sortSidebarProjects({
        projects,
        workspaceSort: sort,
        labelByKey: new Map(),
        timeByKey: new Map(),
      });
      expect(sorted).toBe(projects);
    }
  });
});

function structureDescriptors(seed: number): WorkspaceDescriptor[] {
  const random = rng(seed);
  const workspaces: WorkspaceDescriptor[] = [];
  for (let index = 0; index < 20; index += 1) {
    workspaces.push({
      createdAt: pickTime(random, 0.15),
      lastUserMessageAt: pickTime(random),
      id: `ws-${index}`,
      projectId: `prj-${Math.floor(random() * 3)}`,
      projectDisplayName: "acme/app",
      projectCustomName: null,
      projectRootPath: "/repo",
      workspaceDirectory: `/repo/${index}`,
      projectKind: "git",
      workspaceKind: "worktree",
      name: `branch-${Math.floor(random() * 4)}`,
      status: "done",
      statusEnteredAt: null,
      archivingAt: null,
      diffStat: null,
      scripts: [],
    });
  }
  return workspaces;
}

const STRUCTURE_PROJECTS: ProjectDescriptor[] = [0, 1, 2].map((index) => ({
  projectId: `prj-${index}`,
  projectKey: `key-${index}`,
  projectDisplayName: `project ${index}`,
  projectCustomName: null,
  projectRootPath: `/repo/${index}`,
  projectKind: "git",
}));

function structureOrder(
  workspaces: WorkspaceDescriptor[],
  sort: "created" | "lastPrompt",
): string[][] {
  const order: string[][] = [];
  const { projects } = buildWorkspaceStructure({
    sessions: [{ serverId: "srv", projects: STRUCTURE_PROJECTS, workspaces }],
    workspaceSort: sort,
  });
  for (const project of projects) order.push([project.viewKey].concat(project.workspaceKeys));
  return order;
}

const STRUCTURE_CASES = (["created", "lastPrompt"] as const).flatMap((sort) =>
  SEEDS.map((seed) => ({ sort, seed })),
);

describe("host structure order (Created and Last prompt inside each project)", () => {
  it.each(STRUCTURE_CASES)(
    "does not depend on the order the host sends workspaces in ($sort, seed $seed)",
    ({ sort, seed }) => {
      const workspaces = structureDescriptors(seed);
      const expected = structureOrder(workspaces, sort);
      for (let round = 0; round < 5; round += 1) {
        expect(structureOrder(shuffled(workspaces, rng(seed * 31 + round)), sort)).toEqual(
          expected,
        );
      }
    },
  );
});
