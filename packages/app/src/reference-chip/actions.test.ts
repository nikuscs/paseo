import { describe, expect, it } from "vitest";
import { chipActionTarget, tagActionTarget } from "./actions";

describe("chipActionTarget", () => {
  it("resolves a relative file badge against the workspace root while keeping the relative path", () => {
    expect(
      chipActionTarget(
        { kind: "file", label: "chip.tsx", text: '"packages/app/src/reference-chip/chip.tsx"' },
        "/repo",
      ),
    ).toEqual({
      kind: "path",
      path: "/repo/packages/app/src/reference-chip/chip.tsx",
      relativePath: "packages/app/src/reference-chip/chip.tsx",
    });
  });

  it("keeps an absolute file or directory badge path as-is", () => {
    expect(
      chipActionTarget({ kind: "directory", label: "src", text: "/repo/src" }, "/repo"),
    ).toEqual({ kind: "path", path: "/repo/src" });
  });

  it("extracts the agent id from an agent mention tag", () => {
    expect(
      chipActionTarget({
        kind: "agent",
        label: "Fix login",
        text: "[[agent:3c0d8390-abcd|Fix login]]",
      }),
    ).toEqual({ kind: "agent", agentId: "3c0d8390-abcd" });
  });

  it("extracts the worktree directory rather than the project root for a workspace badge", () => {
    expect(
      chipActionTarget({
        kind: "workspace",
        label: "feat/login",
        text: "[[workspace:/worktrees/paseo/feat-login|feat/login]]",
        projectRootPath: "/projects/paseo",
      }),
    ).toEqual({ kind: "workspace", path: "/worktrees/paseo/feat-login" });
  });

  it("extracts the project root for a project badge", () => {
    expect(
      chipActionTarget({
        kind: "project",
        label: "paseo",
        text: "[[project:/projects/paseo|paseo]]",
        projectRootPath: "/projects/paseo",
      }),
    ).toEqual({ kind: "project", path: "/projects/paseo" });
  });

  it("returns null for non-actionable badge kinds", () => {
    expect(chipActionTarget({ kind: "skill", label: "commit", text: "/commit" })).toBeNull();
    expect(chipActionTarget({ kind: "command", label: "review", text: "/review" })).toBeNull();
    expect(
      chipActionTarget({ kind: "model", label: "Opus", text: "[[model:claude/opus|Opus]]" }),
    ).toBeNull();
  });
});

describe("tagActionTarget", () => {
  it("maps agent, workspace and project tags and ignores model/profile", () => {
    expect(tagActionTarget({ kind: "agent", ref: "agt_1" })).toEqual({
      kind: "agent",
      agentId: "agt_1",
    });
    expect(tagActionTarget({ kind: "workspace", ref: "/worktrees/a" })).toEqual({
      kind: "workspace",
      path: "/worktrees/a",
    });
    expect(tagActionTarget({ kind: "project", ref: "/projects/a" })).toEqual({
      kind: "project",
      path: "/projects/a",
    });
    expect(tagActionTarget({ kind: "model", ref: "claude/opus" })).toBeNull();
    expect(tagActionTarget({ kind: "profile", ref: "prf_1" })).toBeNull();
  });
});
