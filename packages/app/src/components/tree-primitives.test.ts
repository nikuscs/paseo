import { describe, expect, it } from "vitest";
import { treeRowPaddingLeft, TREE_INDENT_PER_LEVEL } from "@/components/tree-primitives";

describe("treeRowPaddingLeft", () => {
  it("indents each level by 12px (compact rows)", () => {
    expect(TREE_INDENT_PER_LEVEL).toBe(12);
    expect(treeRowPaddingLeft(2) - treeRowPaddingLeft(1)).toBe(12);
  });
});
