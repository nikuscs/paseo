import { describe, expect, it } from "vitest";
import { fileAlwaysWraps, sourceWrapsLines } from "./wrapping";

describe("source wrapping", () => {
  it("wraps code only when Wrap lines is on", () => {
    expect(sourceWrapsLines({ filename: "src/app.ts", wrapLines: false })).toBe(false);
    expect(sourceWrapsLines({ filename: "src/app.ts", wrapLines: true })).toBe(true);
  });

  it("always wraps Markdown, whatever its case", () => {
    expect(fileAlwaysWraps("README.MD")).toBe(true);
    expect(fileAlwaysWraps("docs/guide.markdown")).toBe(true);
    expect(sourceWrapsLines({ filename: "README.md", wrapLines: false })).toBe(true);
  });

  it("keeps other extensions on Wrap lines", () => {
    expect(fileAlwaysWraps("notes.mdx")).toBe(false);
    expect(fileAlwaysWraps("Makefile")).toBe(false);
  });
});
