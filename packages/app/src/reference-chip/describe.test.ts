import { describe, expect, it } from "vitest";
import { describeLinkReference, fileChipLabel } from "./describe";

describe("describeLinkReference", () => {
  it("shortens a recognized path to its file name and line", () => {
    expect(describeLinkReference({ url: "/repo/src/app.ts:12", sourceType: "text" })).toMatchObject(
      { kind: "file", label: "app.ts:12", text: "/repo/src/app.ts:12" },
    );
  });

  it("reads an inline-code file name", () => {
    expect(
      describeLinkReference({
        url: "AGENTS.md",
        sourceType: "inline-code",
        workspaceRoot: "/repo",
      }),
    ).toMatchObject({ kind: "file", label: "AGENTS.md" });
  });

  it("keeps a markdown link's own words", () => {
    expect(
      describeLinkReference({ url: "/repo/docs/setup.md", sourceType: "markdown", text: "setup" }),
    ).toMatchObject({ kind: "file", label: "setup" });
  });

  it("shortens a markdown link whose words are its path", () => {
    expect(
      describeLinkReference({
        url: "/repo/docs/setup.md",
        sourceType: "markdown",
        text: "/repo/docs/setup.md",
      }),
    ).toMatchObject({ kind: "file", label: "setup.md" });
  });

  it("reads a trailing separator as a folder", () => {
    expect(
      describeLinkReference({ url: "/repo/src/", sourceType: "markdown", text: "src" }),
    ).toMatchObject({ kind: "directory", label: "src" });
  });

  it("turns a mention tag link into its tag's chip", () => {
    expect(
      describeLinkReference({
        url: "paseo-tag:project/%2Frepo%2Fpaseo",
        sourceType: "markdown",
        text: "paseo",
        serverId: "host-1",
      }),
    ).toMatchObject({
      kind: "project",
      label: "paseo",
      projectRootPath: "/repo/paseo",
      serverId: "host-1",
    });
  });

  it("recognizes a known command", () => {
    expect(
      describeLinkReference({
        url: "/review",
        sourceType: "inline-code",
        commandNames: new Set(["review"]),
      }),
    ).toMatchObject({ kind: "command", label: "review", text: "/review" });
  });

  it("leaves web links alone", () => {
    expect(describeLinkReference({ url: "https://paseo.sh", sourceType: "markdown" })).toBeNull();
  });
});

describe("fileChipLabel", () => {
  it("shows a line range", () => {
    expect(fileChipLabel({ path: "/repo/a.ts", lineStart: 3, lineEnd: 9 })).toBe("a.ts:3-9");
  });
});
