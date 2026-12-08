import { describe, expect, it } from "vitest";
import { archiveAgentsInOrder, selectWorkspaceAgentIdsToArchive } from "./archive-workspace-agents";

describe("selectWorkspaceAgentIdsToArchive", () => {
  it("takes the workspace's open foreground agents only", () => {
    const agents = [
      { id: "open", workspaceId: "ws", archivedAt: null, background: false },
      { id: "subagent", workspaceId: "ws" },
      { id: "archived", workspaceId: "ws", archivedAt: new Date() },
      { id: "background", workspaceId: "ws", background: true },
      { id: "elsewhere", workspaceId: "other" },
    ];
    expect(selectWorkspaceAgentIdsToArchive(agents, "ws")).toEqual(["open", "subagent"]);
  });
});

describe("archiveAgentsInOrder", () => {
  it("returns every agent when all archive", async () => {
    await expect(archiveAgentsInOrder(["a", "b"], async () => {})).resolves.toEqual(["a", "b"]);
  });

  it("returns only the agents that archived when some fail", async () => {
    const archived = await archiveAgentsInOrder(["a", "b", "c"], async (agentId) => {
      if (agentId === "b") throw new Error("host refused");
    });
    expect(archived).toEqual(["a", "c"]);
  });

  it("starts each archive only after the previous one settles", async () => {
    const events: string[] = [];
    await archiveAgentsInOrder(["a", "b"], async (agentId) => {
      events.push(`start ${agentId}`);
      await Promise.resolve();
      events.push(`end ${agentId}`);
    });
    expect(events).toEqual(["start a", "end a", "start b", "end b"]);
  });
});
