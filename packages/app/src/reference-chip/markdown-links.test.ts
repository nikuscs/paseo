import { describe, expect, it } from "vitest";
import { collectMarkdownLinks } from "./markdown-links";

describe("collectMarkdownLinks", () => {
  it("finds markdown links, recognized code spans and recognized text", () => {
    const links = collectMarkdownLinks(
      "See [setup](/repo/docs/setup.md), `AGENTS.md` and src/app.ts:12 or `npm test`.",
      { inlineCode: /^(?:AGENTS\.md)$/, text: /src\/app\.ts:\d+/g },
    );
    expect(links).toEqual([
      { url: "/repo/docs/setup.md", sourceType: "markdown", text: "setup" },
      { url: "AGENTS.md", sourceType: "inline-code" },
      { url: "src/app.ts:12", sourceType: "text" },
    ]);
  });

  it("reads an angle-bracket destination", () => {
    expect(collectMarkdownLinks("[Fix login](<paseo-tag:agent/abc>)", undefined)).toEqual([
      { url: "paseo-tag:agent/abc", sourceType: "markdown", text: "Fix login" },
    ]);
  });
});
