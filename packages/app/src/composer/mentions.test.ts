import { describe, expect, it } from "vitest";
import {
  applyTriggerMentionReplacement,
  buildAgentMentionEntries,
  filterAndRankAgentMentionEntries,
  findActiveAgentMention,
  formatBadgeTooltip,
  formatMentionTag,
  opensProjectWorkspaces,
  parseMentionSegments,
  projectMentionSlug,
  splitMentionTags,
  type AgentMentionEntry,
  type ComposerBadgeSpec,
  type MentionableAgent,
  type MentionableProject,
  type MentionableWorkspace,
  agentMentionBadge,
  imageAttachmentBadge,
  projectMentionBadge,
  removeImageAttachmentMentions,
  resolveImageBadgeLabel,
  workspaceMentionBadge,
} from "./mentions";

describe("formatBadgeTooltip", () => {
  it("shows what a tag points at", () => {
    expect(formatBadgeTooltip("[[model:claude/opus|Opus]]")).toBe("claude/opus");
    expect(formatBadgeTooltip("[[agent:abc-123|Fix login]]")).toBe("abc-123");
  });

  it("shows the filename as tooltip for image tags", () => {
    expect(formatBadgeTooltip("[[image:att-1|cleanshot2025-xx.jpg]]")).toBe("cleanshot2025-xx.jpg");
  });

  it("unquotes file paths and keeps commands as sent", () => {
    expect(formatBadgeTooltip('"src/app.tsx"')).toBe("src/app.tsx");
    expect(formatBadgeTooltip("/2password")).toBe("/2password");
  });
});

describe("model-mention-autocomplete", () => {
  it("opens no menu on #", () => {
    expect(findActiveAgentMention({ text: "#cod", cursorIndex: 4 })).toBeNull();
    expect(findActiveAgentMention({ text: "use #gpt-5.4", cursorIndex: 12 })).toBeNull();
  });

  it("wraps models and profiles as [[kind:ref|name]] tags", () => {
    expect(formatMentionTag("model", "codex/gpt-5.4", "GPT-5.4")).toBe(
      "[[model:codex/gpt-5.4|GPT-5.4]]",
    );
    expect(formatMentionTag("profile", "p1", "Fast [Reviewer] | 2")).toBe(
      "[[profile:p1|Fast (Reviewer) / 2]]",
    );
  });

  it("replaces active $mention range cleanly", () => {
    const mention = findActiveAgentMention({ text: "ask $cod", cursorIndex: 8 })!;
    expect(
      applyTriggerMentionReplacement({
        text: "ask $cod",
        mention,
        emitText: "[[model:codex/gpt-5.4|GPT-5.4]]",
      }),
    ).toBe("ask [[model:codex/gpt-5.4|GPT-5.4]] ");
  });
});

function modelEntry(id: string, label: string, provider: string, modelId: string) {
  return {
    kind: "model",
    id: `model:${id}`,
    label,
    description: "",
    provider,
    providerLabel: provider === "codex" ? "Codex" : "Claude",
    modelId,
    emitText: `[[model:${provider}/${modelId}|${label}]]`,
  } satisfies AgentMentionEntry;
}

function profileEntry(id: string, label: string, provider: string, modelId: string) {
  return {
    kind: "profile",
    id: `profile:${id}`,
    label,
    description: "Codex · GPT-5.4",
    provider,
    providerLabel: provider === "codex" ? "Codex" : "Claude",
    modelId,
    emitText: `[[profile:${id}|${label}]]`,
  } satisfies AgentMentionEntry;
}

describe("profile-and-model-mentions", () => {
  const claudeOpus = modelEntry("claude:opus", "Claude Opus 4.6", "claude", "opus");
  const gpt = modelEntry("codex:gpt-5.4", "GPT-5.4", "codex", "gpt-5.4");
  const reviewer = profileEntry("p1", "Codex Reviewer", "codex", "gpt-5.4");
  const ids = (entries: AgentMentionEntry[]) => entries.map((entry) => entry.id);

  it("ranks profiles before models on ties and finds models by provider", () => {
    const entries = [claudeOpus, gpt, reviewer];

    expect(ids(filterAndRankAgentMentionEntries(entries, "codex"))).toEqual([
      "profile:p1",
      "model:codex:gpt-5.4",
    ]);
    expect(ids(filterAndRankAgentMentionEntries(entries, "opus"))).toEqual(["model:claude:opus"]);
    expect(filterAndRankAgentMentionEntries(entries, "zzzzzz")).toEqual([]);
  });

  it("matches spaced model names from a query typed without spaces", () => {
    const entries = [
      profileEntry("opus-medium", "Opus 5.5 Medium (1M)", "claude", "claude-opus-5-5"),
      modelEntry("claude:sonnet", "Sonnet 5.5", "claude", "claude-sonnet-5-5"),
    ];

    expect(ids(filterAndRankAgentMentionEntries(entries, "opus5.5med"))).toEqual([
      "profile:opus-medium",
    ]);
  });

  it("lists profiles but no models on a bare $", () => {
    const entries = [
      ...buildAgentMentionEntries({
        agents: [agent({ id: "a1", title: "Fix", lastActivityAt: new Date(3) })],
        workspaces,
        projects,
        currentAgentId: "me",
        untitledAgentLabel: "Untitled agent",
      }),
      claudeOpus,
      reviewer,
    ];

    expect(ids(filterAndRankAgentMentionEntries(entries, ""))).toEqual([
      "profile:p1",
      "agent:a1",
      "project:p-paseo",
      "project:p-blog",
    ]);
  });

  it("ranks a name match before a details match, whatever the kind", () => {
    const entries = [
      gpt,
      agent2("a1", "Codex helper", 5),
      profileEntry("p2", "Reviewer", "codex", "x"),
    ];

    // The agent matches by name; the model and the profile only by provider, profile first.
    expect(ids(filterAndRankAgentMentionEntries(entries, "codex"))).toEqual([
      "agent:a1",
      "profile:p2",
      "model:codex:gpt-5.4",
    ]);
  });

  it("puts a model ahead of an agent named alike", () => {
    const entries = [agent2("a1", "Fix", 5), modelEntry("claude:fix", "Fix", "claude", "fix")];

    expect(ids(filterAndRankAgentMentionEntries(entries, "fix"))).toEqual([
      "model:claude:fix",
      "agent:a1",
    ]);
  });

  it("caps at 100 and groups five kinds with the best match first", () => {
    const entry = (
      kind: AgentMentionEntry["kind"],
      id: string,
      at?: number,
    ): AgentMentionEntry => ({
      kind,
      id: `${kind}:${id}`,
      label: "Item",
      description: "",
      emitText: "",
      lastActivityAt: at,
    });
    const entries = [
      entry("model", "m"),
      entry("agent", "a", 5),
      entry("profile", "p"),
      entry("project", "j", 4),
      entry("workspace", "w", 3),
    ];

    expect(ids(filterAndRankAgentMentionEntries(entries, "item"))).toEqual([
      "profile:p",
      "model:m",
      "agent:a",
      "workspace:w",
      "project:j",
    ]);
  });
});

function agent2(id: string, title: string, at: number) {
  return buildAgentMentionEntries({
    agents: [agent({ id, title, lastActivityAt: new Date(at) })],
    workspaces: new Map(),
    projects: new Map(),
    currentAgentId: "me",
    untitledAgentLabel: "Untitled agent",
  })[0];
}

const projects = new Map<string, MentionableProject>([
  [
    "p-paseo",
    {
      projectId: "p-paseo",
      projectDisplayName: "getpaseo/paseo",
      projectCustomName: "Paseo",
      projectRootPath: "/repo/paseo",
    },
  ],
  [
    "p-blog",
    {
      projectId: "p-blog",
      projectDisplayName: "blog",
      projectCustomName: null,
      projectRootPath: "/repo/blog",
    },
  ],
]);

const workspaces = new Map<string, MentionableWorkspace>([
  [
    "w-main",
    { id: "w-main", name: "main", projectId: "p-paseo", workspaceDirectory: "/repo/paseo" },
  ],
  [
    "w-feat",
    {
      id: "w-feat",
      name: "feat/composer",
      projectId: "p-paseo",
      workspaceDirectory: "/worktrees/composer",
      lastUserMessageAt: new Date(5),
    },
  ],
  ["w-blog", { id: "w-blog", name: "main", projectId: "p-blog", workspaceDirectory: "/repo/blog" }],
  [
    "w-hidden",
    {
      id: "w-hidden",
      name: "closing",
      projectId: "p-blog",
      workspaceDirectory: "/worktrees/closing",
      archivingAt: "2026-11-28T00:00:00Z",
    },
  ],
]);

function agent(overrides: Partial<MentionableAgent> & { id: string }): MentionableAgent {
  return {
    title: null,
    provider: "claude",
    status: "idle",
    lastActivityAt: new Date(0),
    ...overrides,
  };
}

describe("agent-mention-autocomplete", () => {
  it("opens on a bare $ or $ followed by a letter at a word start", () => {
    expect(findActiveAgentMention({ text: "ask $rev", cursorIndex: 8 })).toEqual({
      start: 4,
      end: 8,
      query: "rev",
    });
    expect(findActiveAgentMention({ text: "ask $", cursorIndex: 5 })).toEqual({
      start: 4,
      end: 5,
      query: "",
    });
    expect(findActiveAgentMention({ text: "costs $5", cursorIndex: 8 })).toBeNull();
    expect(findActiveAgentMention({ text: "a$b", cursorIndex: 3 })).toBeNull();
    expect(findActiveAgentMention({ text: "$rev done", cursorIndex: 9 })).toEqual({
      start: 0,
      end: 9,
      query: "rev done",
    });
  });

  it("continues a query across spaces, but not across lines or into a number", () => {
    expect(findActiveAgentMention({ text: "ask $fix login", cursorIndex: 14 })).toEqual({
      start: 4,
      end: 14,
      query: "fix login",
    });
    // A later trigger starts its own token, so a stale `$word more words` never blocks it.
    expect(findActiveAgentMention({ text: "$old words $fi", cursorIndex: 14 })).toEqual({
      start: 11,
      end: 14,
      query: "fi",
    });
    expect(findActiveAgentMention({ text: "$old words $5", cursorIndex: 13 })).toBeNull();
    expect(findActiveAgentMention({ text: "$fix\nlogin", cursorIndex: 10 })).toBeNull();
    expect(findActiveAgentMention({ text: "$5 a day", cursorIndex: 8 })).toBeNull();
    expect(findActiveAgentMention({ text: "$ fix", cursorIndex: 5 })).toBeNull();
    expect(findActiveAgentMention({ text: 'say "$fix it"', cursorIndex: 11 })).toBeNull();
  });

  it("ends a query that no name could be", () => {
    const longest = "a".repeat(80);
    expect(findActiveAgentMention({ text: `$${longest}`, cursorIndex: 81 })).toEqual({
      start: 0,
      end: 81,
      query: longest,
    });
    expect(findActiveAgentMention({ text: `$${longest}a`, cursorIndex: 82 })).toBeNull();
    const prose =
      "$HOME is where the heart is and so on and on until this line runs well past any name a row could have";
    expect(findActiveAgentMention({ text: prose, cursorIndex: prose.length })).toBeNull();
  });

  it("formats references with a readable name and the id or folder", () => {
    expect(formatMentionTag("agent", "abc-123", "Fix login")).toBe("[[agent:abc-123|Fix login]]");
    expect(formatMentionTag("project", "/repo/paseo", "paseo")).toBe(
      "[[project:/repo/paseo|paseo]]",
    );
    expect(formatMentionTag("workspace", "/worktrees/login", "feat/login")).toBe(
      "[[workspace:/worktrees/login|feat/login]]",
    );
  });

  it("lists other open agents, workspaces and projects, skipping archived and background ones", () => {
    const entries = buildAgentMentionEntries({
      agents: [
        agent({ id: "me", title: "Current", workspaceId: "w-main" }),
        agent({ id: "a1", title: "Review PR", workspaceId: "w-feat", provider: "codex" }),
        agent({ id: "a2", title: "Old", archivedAt: new Date(1) }),
        agent({ id: "a3", title: "Hidden", background: true }),
        agent({ id: "a4", workspaceId: "w-blog" }),
      ],
      workspaces,
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });

    expect(entries.map((entry) => entry.id)).toEqual([
      "agent:a1",
      "agent:a4",
      "workspace:w-main",
      "workspace:w-feat",
      "workspace:w-blog",
      "project:p-paseo",
      "project:p-blog",
    ]);
    expect(entries[0]).toMatchObject({
      label: "Review PR",
      description: "feat/composer · Paseo",
      provider: "codex",
      emitText: "[[agent:a1|Review PR]]",
      agentProject: { name: "Paseo", rootPath: "/repo/paseo" },
    });
    expect(entries[0].projectRootPath).toBeUndefined();
    expect(entries[1]).toMatchObject({
      label: "Untitled agent",
      description: "main · blog",
      agentProject: { name: "blog", rootPath: "/repo/blog" },
    });
    expect(entries[3]).toMatchObject({
      label: "feat/composer",
      description: "Paseo · /worktrees/composer",
      emitText: "[[workspace:/worktrees/composer|feat/composer]]",
      projectRootPath: "/repo/paseo",
    });
    expect(entries[5]).toMatchObject({
      label: "Paseo",
      projectSlug: "paseo",
      workspaceCount: 2,
      emitText: "[[project:/repo/paseo|Paseo]]",
      projectRootPath: "/repo/paseo",
    });
  });

  it("badges a workspace, project or agent added from outside the menu as the menu does", () => {
    const entries = buildAgentMentionEntries({
      agents: [agent({ id: "a4", workspaceId: "w-blog", provider: "codex" })],
      workspaces,
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });
    const picked = (id: string) => {
      const entry = entries.find((candidate) => candidate.id === id)!;
      return {
        kind: entry.kind,
        label: entry.label,
        text: entry.emitText,
        provider: entry.provider,
        projectRootPath: entry.projectRootPath,
      };
    };
    const defined = (badge: object) =>
      Object.fromEntries(Object.entries(badge).filter(([, value]) => value !== undefined));

    expect(workspaceMentionBadge(workspaces.get("w-feat")!, projects.get("p-paseo"))).toEqual(
      defined(picked("workspace:w-feat")),
    );
    expect(projectMentionBadge(projects.get("p-paseo")!)).toEqual(
      defined(picked("project:p-paseo")),
    );
    expect(
      agentMentionBadge({ id: "a4", title: null, provider: "codex" }, "Untitled agent"),
    ).toEqual(defined(picked("agent:a4")));
  });

  it("lists the latest agents, then projects by latest activity; workspaces only when typed", () => {
    const entries = buildAgentMentionEntries({
      agents: [
        agent({ id: "old", title: "Old idle", workspaceId: "w-blog", lastActivityAt: new Date(1) }),
        agent({
          id: "run",
          title: "Busy",
          workspaceId: "w-blog",
          status: "running",
          lastActivityAt: new Date(2),
        }),
        agent({
          id: "here",
          title: "Sibling",
          workspaceId: "w-main",
          lastActivityAt: new Date(9),
        }),
      ],
      workspaces,
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });

    expect(filterAndRankAgentMentionEntries(entries, "").map((entry) => entry.id)).toEqual([
      "agent:here",
      "agent:run",
      "agent:old",
      "project:p-paseo",
      "project:p-blog",
    ]);
    expect(filterAndRankAgentMentionEntries(entries, "composer").map((entry) => entry.id)).toEqual([
      "workspace:w-feat",
    ]);
    expect(filterAndRankAgentMentionEntries(entries, "blog").map((entry) => entry.id)).toContain(
      "project:p-blog",
    );
    expect(filterAndRankAgentMentionEntries(entries, "zzzz")).toEqual([]);
  });

  it("dates a workspace by its latest signal and a project by its latest workspace", () => {
    const entries = buildAgentMentionEntries({
      agents: [
        agent({ id: "me", workspaceId: "w-main", lastActivityAt: new Date(40) }),
        agent({ id: "a1", workspaceId: "w-feat", lastActivityAt: new Date(7) }),
        agent({
          id: "gone",
          workspaceId: "w-blog",
          archivedAt: new Date(1),
          lastActivityAt: new Date(900),
        }),
        agent({
          id: "bg",
          workspaceId: "w-blog",
          background: true,
          lastActivityAt: new Date(900),
        }),
      ],
      workspaces: new Map([
        ...workspaces,
        [
          "w-blog",
          {
            id: "w-blog",
            name: "main",
            projectId: "p-blog",
            workspaceDirectory: "/repo/blog",
            activityAt: new Date(20),
            lastUserMessageAt: new Date(30),
          },
        ],
      ]),
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });
    const activity = (id: string) => entries.find((entry) => entry.id === id)?.lastActivityAt;

    // The current agent dates its own workspace.
    expect(activity("workspace:w-main")).toBe(40);
    // The agent (7) is newer than the workspace's last user message (5).
    expect(activity("workspace:w-feat")).toBe(7);
    // Archived and background agents do not count; the message (30) beats the activity (20).
    expect(activity("workspace:w-blog")).toBe(30);
    expect(activity("project:p-paseo")).toBe(40);
    expect(activity("project:p-blog")).toBe(30);
    // A closing workspace is not listed.
    expect(activity("workspace:w-hidden")).toBeUndefined();
    expect(filterAndRankAgentMentionEntries(entries, "paseo/").map((e) => e.id)).toEqual([
      "workspace:w-main",
      "workspace:w-feat",
      "project:p-paseo",
    ]);
  });

  it("orders each kind by latest activity, then label, and ties on a query by activity", () => {
    const entries = buildAgentMentionEntries({
      agents: [
        agent({ id: "x1", title: "Tidy A", lastActivityAt: new Date(1) }),
        agent({ id: "x2", title: "Tidy B", lastActivityAt: new Date(3) }),
        agent({ id: "x3", title: "Tidy C", lastActivityAt: new Date(3) }),
      ],
      workspaces: new Map(),
      projects: new Map(),
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });

    expect(filterAndRankAgentMentionEntries(entries, "").map((e) => e.id)).toEqual([
      "agent:x2",
      "agent:x3",
      "agent:x1",
    ]);
    // Equal match scores fall back to latest activity.
    expect(filterAndRankAgentMentionEntries(entries, "tidy").map((e) => e.id)).toEqual([
      "agent:x2",
      "agent:x3",
      "agent:x1",
    ]);
  });

  it("gives an agent no project when its workspace is unknown", () => {
    const entries = buildAgentMentionEntries({
      agents: [agent({ id: "a1", workspaceId: "w-gone" })],
      workspaces,
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });

    expect(entries.find((entry) => entry.id === "agent:a1")?.agentProject).toBeUndefined();
  });

  describe("branch", () => {
    function build(currentBranch: string | null | undefined) {
      return buildAgentMentionEntries({
        agents: [agent({ id: "a1", title: "Fix", workspaceId: "w-feat" })],
        workspaces: new Map([
          [
            "w-feat",
            {
              id: "w-feat",
              name: "feat/composer",
              title: "Composer work",
              projectId: "p-paseo",
              workspaceDirectory: "/worktrees/composer",
              gitRuntime: currentBranch === undefined ? undefined : { currentBranch },
            },
          ],
        ]),
        projects,
        currentAgentId: "me",
        untitledAgentLabel: "Untitled agent",
      });
    }
    const descriptionOf = (entries: AgentMentionEntry[], id: string) =>
      entries.find((entry) => entry.id === id)?.description;
    const detailsInProjectOf = (entries: AgentMentionEntry[], id: string) =>
      entries.find((entry) => entry.id === id)?.detailsInProject;

    it("adds the branch between the workspace and the project when it differs from the name", () => {
      const entries = build("feat/login");

      expect(descriptionOf(entries, "agent:a1")).toBe("Composer work · feat/login · Paseo");
      expect(descriptionOf(entries, "workspace:w-feat")).toBe(
        "Paseo · feat/login · /worktrees/composer",
      );
      expect(detailsInProjectOf(entries, "workspace:w-feat")).toBe(
        "feat/login · /worktrees/composer",
      );
    });

    it("leaves the branch out when it is the shown name, missing or detached", () => {
      expect(descriptionOf(build("Composer work"), "agent:a1")).toBe("Composer work · Paseo");
      expect(descriptionOf(build(null), "agent:a1")).toBe("Composer work · Paseo");
      expect(descriptionOf(build("HEAD"), "agent:a1")).toBe("Composer work · Paseo");
      expect(descriptionOf(build(undefined), "agent:a1")).toBe("Composer work · Paseo");
      expect(descriptionOf(build("  "), "workspace:w-feat")).toBe("Paseo · /worktrees/composer");
    });

    it("finds an agent by its workspace's branch, but not the workspace", () => {
      const found = filterAndRankAgentMentionEntries(build("feat/login"), "login");

      expect(found).toHaveLength(1);
      expect(found[0].id).toBe("agent:a1");
    });
  });

  it("does not match a query spread letter by letter across a long title", () => {
    const entries = buildAgentMentionEntries({
      agents: [agent({ id: "long", title: 'agent said we cant "slop" with the base line?' })],
      workspaces: new Map(),
      projects: new Map(),
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });

    expect(filterAndRankAgentMentionEntries(entries, "tiptap")).toEqual([]);
    expect(filterAndRankAgentMentionEntries(entries, "baseline").map((e) => e.id)).toEqual([
      "agent:long",
    ]);
  });

  it("forgives typos in a name, after every exact match", () => {
    const entries = buildAgentMentionEntries({
      agents: [agent({ id: "kit", title: "Igerslike kit upgrade" })],
      workspaces: new Map(),
      projects: new Map([
        [
          "p-igerslike",
          {
            projectId: "p-igerslike",
            projectDisplayName: "nikuscs/igerslike-effect",
            projectCustomName: "IGERSLIKE",
            projectRootPath: "/repo/igerslike-effect",
          },
        ],
      ]),
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });
    const ids = (query: string) =>
      filterAndRankAgentMentionEntries(entries, query)
        .map((entry) => entry.id)
        .sort();

    // A swap, and three slips that only similarity forgives.
    expect(ids("igerslkie")).toEqual(["agent:kit", "project:p-igerslike"]);
    expect(ids("igerkile")).toEqual(["agent:kit", "project:p-igerslike"]);
    // An exact hit still wins over a typo reading.
    expect(ids("kit")).toEqual(["agent:kit"]);
  });

  it("opens a project's workspaces with project/ and keeps the whole project last", () => {
    const entries = buildAgentMentionEntries({
      agents: [],
      workspaces,
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });
    const paseo = entries.find((entry) => entry.id === "project:p-paseo")!;
    const blog = entries.find((entry) => entry.id === "project:p-blog")!;

    expect(projectMentionSlug("/Users/me/My Repo/")).toBe("my-repo");
    expect(opensProjectWorkspaces(paseo, "pas")).toBe(true);
    expect(opensProjectWorkspaces(paseo, "paseo/")).toBe(false);
    expect(opensProjectWorkspaces(blog, "blo")).toBe(false);

    expect(filterAndRankAgentMentionEntries(entries, "paseo/").map((e) => e.id)).toEqual([
      "workspace:w-feat",
      "workspace:w-main",
      "project:p-paseo",
    ]);
    expect(filterAndRankAgentMentionEntries(entries, "paseo/feat").map((e) => e.id)).toEqual([
      "workspace:w-feat",
      "project:p-paseo",
    ]);
    // An unknown project before the slash falls back to a normal search.
    expect(filterAndRankAgentMentionEntries(entries, "nope/x")).toEqual([]);
  });

  it("keeps every project reachable on an empty query when many agents are open", () => {
    const entries = buildAgentMentionEntries({
      agents: Array.from({ length: 12 }, (_, index) =>
        agent({ id: `a${index}`, title: `Agent ${index}`, lastActivityAt: new Date(index) }),
      ),
      workspaces,
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });

    const ids = filterAndRankAgentMentionEntries(entries, "").map((entry) => entry.id);
    expect(ids.filter((id) => id.startsWith("agent:"))).toHaveLength(8);
    expect(ids[0]).toBe("agent:a11");
    expect(ids.slice(-2)).toEqual(["project:p-paseo", "project:p-blog"]);
  });

  describe("multi-word queries", () => {
    const entries = buildAgentMentionEntries({
      agents: [
        agent({
          id: "a1",
          title: "Fix login bug",
          workspaceId: "w-feat",
          lastActivityAt: new Date(2),
        }),
        agent({ id: "a2", title: "Review", workspaceId: "w-feat", lastActivityAt: new Date(1) }),
      ],
      workspaces: new Map([
        ...workspaces,
        [
          "w-spaced",
          {
            id: "w-spaced",
            name: "login page",
            projectId: "p-paseo",
            workspaceDirectory: "/worktrees/login-page",
          },
        ],
      ]),
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });
    const idsFor = (query: string) =>
      filterAndRankAgentMentionEntries(entries, query).map((entry) => entry.id);

    it("matches the name across spaces, words in order", () => {
      expect(idsFor("fix login")).toEqual(["agent:a1"]);
      expect(idsFor("login fix")).toEqual([]);
      expect(idsFor("fix login bug")).toEqual(["agent:a1"]);
    });

    it("matches names only after the first space, not details, provider or path", () => {
      // The details line holds `feat/composer · Paseo`; one word still finds it there.
      expect(idsFor("composer")).toContain("agent:a1");
      expect(idsFor("composer paseo")).toEqual([]);
      expect(idsFor("review paseo")).toEqual([]);
    });

    it("finds a workspace with spaces in its name under its project", () => {
      expect(idsFor("paseo/login pa")).toEqual(["workspace:w-spaced", "project:p-paseo"]);
      expect(idsFor("paseo/login zzz")).toEqual(["project:p-paseo"]);
    });
  });

  describe("kind preference", () => {
    const entry = (
      kind: AgentMentionEntry["kind"],
      label: string,
      overrides: Partial<AgentMentionEntry> = {},
    ): AgentMentionEntry => ({
      kind,
      id: `${kind}:${label}`,
      label,
      description: "",
      emitText: "",
      ...overrides,
    });
    const ids = (entries: AgentMentionEntry[], query: string) =>
      filterAndRankAgentMentionEntries(entries, query).map((found) => found.id);

    it("lists profiles, then the latest agents, then projects on a bare $", () => {
      const entries = [
        entry("project", "Paseo"),
        entry("model", "Opus"),
        entry("workspace", "main"),
        entry("agent", "Fixer", { lastActivityAt: 5 }),
        entry("profile", "Reviewer"),
      ];

      expect(ids(entries, "")).toEqual(["profile:Reviewer", "agent:Fixer", "project:Paseo"]);
    });

    it("orders matches of the same quality profile, model, agent, workspace, project", () => {
      const entries = [
        entry("project", "Opal project", { lastActivityAt: 9 }),
        entry("workspace", "Opal workspace", { lastActivityAt: 9 }),
        entry("agent", "Opal agent", { lastActivityAt: 9 }),
        entry("model", "Opal model"),
        entry("profile", "Opal profile"),
      ];

      expect(ids(entries, "opal")).toEqual([
        "profile:Opal profile",
        "model:Opal model",
        "agent:Opal agent",
        "workspace:Opal workspace",
        "project:Opal project",
      ]);
    });

    it("lets a better match tier lead whatever the kind", () => {
      const entries = [
        entry("agent", "Fix paseo bug", { lastActivityAt: 9 }),
        entry("profile", "Paseo reviewer"),
        entry("project", "paseo"),
      ];

      expect(ids(entries, "paseo")[0]).toBe("project:paseo");
    });

    it("lets a name match outrank a preferred kind that only matches in its details", () => {
      const entries = [
        entry("profile", "Reviewer", { description: "Codex · opal" }),
        entry("project", "Opal"),
      ];

      expect(ids(entries, "opal")).toEqual(["project:Opal", "profile:Reviewer"]);
    });
  });

  it("ranks name matches above matches on the second line", () => {
    const entries = buildAgentMentionEntries({
      agents: [agent({ id: "ally", title: "Ally", workspaceId: "w-bot" })],
      workspaces: new Map([
        ["w-bot", { id: "w-bot", name: "Bot", projectId: "p-paseo", workspaceDirectory: "/bots" }],
      ]),
      projects,
      currentAgentId: "me",
      untitledAgentLabel: "Untitled agent",
    });

    expect(filterAndRankAgentMentionEntries(entries, "b").map((entry) => entry.id)).toEqual([
      "workspace:w-bot",
      "project:p-blog",
      "agent:ally",
    ]);
  });
});

describe("agent-mention-grouping", () => {
  // The label decides the match tier for the query "item": exact, whole word, prefix, inside.
  function entry(
    kind: AgentMentionEntry["kind"],
    id: string,
    label: string,
    lastActivityAt = 0,
  ): AgentMentionEntry {
    return {
      kind,
      id: `${kind}:${id}`,
      label,
      description: "",
      emitText: "",
      lastActivityAt,
    };
  }

  function agentsFrom(
    prefix: string,
    label: string,
    count: number,
    firstActivity: number,
  ): AgentMentionEntry[] {
    const agents: AgentMentionEntry[] = [];
    for (let i = 0; i < count; i += 1)
      agents.push(entry("agent", `${prefix}${i}`, label, firstActivity + i));
    return agents;
  }

  it("groups by kind in the order each kind first appears, keeping the top entry", () => {
    // Ranked: p1 (exact), a1 (whole word), then the inside matches by preference a2, w1, p2.
    const entries = [
      entry("project", "p2", "Xitem p"),
      entry("agent", "a2", "Xitem a"),
      entry("workspace", "w1", "Xitem w"),
      entry("agent", "a1", "Item x"),
      entry("project", "p1", "Item"),
    ];

    expect(filterAndRankAgentMentionEntries(entries, "item").map((item) => item.id)).toEqual([
      "project:p1",
      "project:p2",
      "agent:a1",
      "agent:a2",
      "workspace:w1",
    ]);
  });

  it("cuts the ranking at 100 before grouping", () => {
    const entries = [
      ...agentsFrom("a", "Item a", 90, 2000),
      entry("project", "p", "Itemx", 1500),
      ...agentsFrom("late", "Zitem l", 30, 100),
    ];

    const ranked = filterAndRankAgentMentionEntries(entries, "item");

    // Grouping first would push the project past the cap; cutting first keeps it.
    expect(ranked).toHaveLength(100);
    expect(ranked[0].id).toBe("agent:a89");
    expect(ranked.at(-1)?.id).toBe("project:p");
    expect(ranked.filter((item) => item.kind === "agent")).toHaveLength(99);
  });
});

describe("parseMentionSegments", () => {
  it("finds tags anywhere and a skill only at the start", () => {
    expect(
      parseMentionSegments("/review ask [[agent:a1|Ally]] about /tmp in [[project:/repo/x|x]]"),
    ).toEqual([
      { type: "skill", name: "review", raw: "/review" },
      { type: "text", text: " ask " },
      { type: "tag", kind: "agent", ref: "a1", name: "Ally", raw: "[[agent:a1|Ally]]" },
      { type: "text", text: " about /tmp in " },
      { type: "tag", kind: "project", ref: "/repo/x", name: "x", raw: "[[project:/repo/x|x]]" },
    ]);
  });

  describe("with known badges", () => {
    const skill = (name: string): ComposerBadgeSpec => ({
      kind: "skill",
      label: name,
      text: `/${name}`,
    });
    const file: ComposerBadgeSpec = { kind: "file", label: "app.ts", text: '"src/app.ts"' };
    const directory: ComposerBadgeSpec = { kind: "directory", label: "src", text: '"src/lib"' };
    const known = new Map([skill("review"), file, directory].map((badge) => [badge.text, badge]));
    const badge = (spec: ComposerBadgeSpec) => ({ type: "badge", badge: spec, raw: spec.text });

    it("draws a skill picked mid-message as a pill", () => {
      expect(parseMentionSegments("ok, but opus high to review it /review", known)).toEqual([
        { type: "text", text: "ok, but opus high to review it " },
        badge(skill("review")),
      ]);
    });

    it("draws a skill next to punctuation", () => {
      expect(parseMentionSegments("run /review.", known)).toEqual([
        { type: "text", text: "run " },
        badge(skill("review")),
        { type: "text", text: "." },
      ]);
      expect(parseMentionSegments("(/review)", known)).toEqual([
        { type: "text", text: "(" },
        badge(skill("review")),
        { type: "text", text: ")" },
      ]);
    });

    it("draws a remembered file and directory in the middle of a message", () => {
      expect(parseMentionSegments('look at "src/app.ts" and "src/lib" now', known)).toEqual([
        { type: "text", text: "look at " },
        badge(file),
        { type: "text", text: " and " },
        badge(directory),
        { type: "text", text: " now" },
      ]);
    });

    it("keeps a tag, a file and a skill in order", () => {
      expect(
        parseMentionSegments('[[agent:a1|Ally]] read "src/app.ts" then /review', known),
      ).toEqual([
        { type: "tag", kind: "agent", ref: "a1", name: "Ally", raw: "[[agent:a1|Ally]]" },
        { type: "text", text: " read " },
        badge(file),
        { type: "text", text: " then " },
        badge(skill("review")),
      ]);
    });

    it("keeps paths, longer names, unknown names and unpicked quotes as text", () => {
      for (const text of [
        "see /tmp and /usr/bin",
        "in src/review",
        "see /review/notes",
        "at https://x.dev/review",
        "run /review-pr",
        "run /other",
        'open "src/never-picked.ts"',
      ]) {
        expect(parseMentionSegments(text, known)).toEqual([{ type: "text", text }]);
      }
    });

    it("draws a leading skill whether or not it is known", () => {
      expect(parseMentionSegments("/other and /review", known)).toEqual([
        { type: "skill", name: "other", raw: "/other" },
        { type: "text", text: " and " },
        badge(skill("review")),
      ]);
    });

    const plain = (text: string) => [{ type: "text", text }];

    it("keeps a skill and a file in an inline code span as text", () => {
      for (const text of ["run `run /review --fix` now", 'open `"src/app.ts"` now', "`/review`"]) {
        expect(parseMentionSegments(text, known)).toEqual(plain(text));
      }
    });

    it("keeps a skill and a file in a fenced block, closed or not, as text", () => {
      for (const text of [
        'before\n```sh\n/review "src/app.ts"\n```\nafter',
        'before\n```\n/review "src/app.ts"',
        "```ts /review```",
      ]) {
        expect(parseMentionSegments(text, known)).toEqual(plain(text));
      }
    });

    it("draws a pill right after a closed code span on the same line", () => {
      expect(parseMentionSegments("`code` /review", known)).toEqual([
        { type: "text", text: "`code` " },
        badge(skill("review")),
      ]);
    });

    it("draws a pill for a lone backtick that closes nothing", () => {
      expect(parseMentionSegments("it`s /review", known)).toEqual([
        { type: "text", text: "it`s " },
        badge(skill("review")),
      ]);
    });

    it("still draws a tag inside backticks", () => {
      expect(parseMentionSegments("`ask [[agent:a1|Ally]]`", known)).toEqual([
        { type: "text", text: "`ask " },
        { type: "tag", kind: "agent", ref: "a1", name: "Ally", raw: "[[agent:a1|Ally]]" },
        { type: "text", text: "`" },
      ]);
    });

    it("draws a leading remembered command as its own badge", () => {
      const compact: ComposerBadgeSpec = { kind: "command", label: "compact", text: "/compact" };
      expect(parseMentionSegments("/compact now", new Map([[compact.text, compact]]))).toEqual([
        badge(compact),
        { type: "text", text: " now" },
      ]);
    });

    it("parses brackets and remembered tags as before", () => {
      const tag: ComposerBadgeSpec = {
        kind: "agent",
        label: "Ally",
        text: "[[agent:a1|Ally]]",
        provider: "claude",
      };
      expect(
        parseMentionSegments(
          "a [b] [[agent:a1|Ally]] [c] /review",
          new Map([
            [tag.text, tag],
            [skill("review").text, skill("review")],
          ]),
        ),
      ).toEqual([
        { type: "text", text: "a [b] " },
        { type: "tag", kind: "agent", ref: "a1", name: "Ally", raw: "[[agent:a1|Ally]]" },
        { type: "text", text: " [c] " },
        badge(skill("review")),
      ]);
    });
  });

  it("leaves unknown kinds and broken tags as text", () => {
    expect(parseMentionSegments("[[note:x|y]] and [[agent:a1|open")).toEqual([
      { type: "text", text: "[[note:x|y]] and [[agent:a1|open" },
    ]);
  });
});

describe("formatMentionTag", () => {
  it.each([
    ["a folder with brackets", "/x/app[2]", "app[2]"],
    ["a ref with bars and percent signs", "/x/a|b%5D%", "a|b"],
    ["a ref and name with line breaks", "/x/line\nbreak\r\nhere", "line\nbreak\r\n  here"],
    ["a model ref", "codex/gpt-5.4", "GPT-5.4"],
  ])("round-trips %s", (_case, ref, name) => {
    const raw = formatMentionTag("project", ref, name);
    expect(raw).not.toMatch(/[\n\r]/);
    const segments = splitMentionTags(`see ${raw} now`);
    expect(segments).toEqual([
      { type: "text", text: "see " },
      {
        type: "tag",
        kind: "project",
        ref,
        name: name.replace(/\s+/g, " ").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\|/g, "/"),
        raw,
      },
      { type: "text", text: " now" },
    ]);
  });

  it("escapes only the characters that would end the tag", () => {
    expect(formatMentionTag("project", "/x/app[2]", "app[2]")).toBe(
      "[[project:/x/app[2%5D|app(2)]]",
    );
  });
});

describe("imageAttachmentBadge", () => {
  it("builds an inline image tag from the attachment filename or MIME type", () => {
    expect(
      imageAttachmentBadge({
        id: "att-1",
        fileName: "cleanshot2025-xx.jpg",
        mimeType: "image/jpeg",
      }),
    ).toEqual({
      kind: "image",
      label: "cleanshot2025-xx.jpg",
      text: "[[image:att-1|cleanshot2025-xx.jpg]]",
    });

    expect(resolveImageBadgeLabel({ fileName: null, mimeType: "image/png" })).toBe("image.png");
    expect(
      resolveImageBadgeLabel({ fileName: "/tmp/nested/shot.webp", mimeType: "image/webp" }),
    ).toBe("shot.webp");
    expect(
      imageAttachmentBadge({
        id: "att-2",
        fileName: "CleanShot [final] | 2.png",
        mimeType: "image/png",
      }),
    ).toEqual({
      kind: "image",
      label: "CleanShot (final) / 2.png",
      text: "[[image:att-2|CleanShot (final) / 2.png]]",
    });
  });

  it("parses image tags in sent messages and removes them cleanly when unattached", () => {
    const text = "check here this image [[image:att-1|cleanshot2025-xx.jpg]] please";
    expect(parseMentionSegments(text)).toEqual([
      { type: "text", text: "check here this image " },
      {
        type: "tag",
        kind: "image",
        ref: "att-1",
        name: "cleanshot2025-xx.jpg",
        raw: "[[image:att-1|cleanshot2025-xx.jpg]]",
      },
      { type: "text", text: " please" },
    ]);

    expect(removeImageAttachmentMentions(text, "att-1")).toBe("check here this image please");
    expect(
      removeImageAttachmentMentions("check here [[image:att-1|cleanshot2025-xx.jpg]] ", "att-1"),
    ).toBe("check here ");
    expect(removeImageAttachmentMentions("[[image:att-1|cleanshot2025-xx.jpg]] ", "att-1")).toBe(
      "",
    );
    expect(removeImageAttachmentMentions(text, "other-id")).toBe(text);
  });
});
