import { describe, expect, it } from "vitest";

import {
  hasVisibleOrderChanged,
  mergeIntoVisibleSlots,
  mergeWithRemainder,
} from "./sidebar-reorder";

describe("hasVisibleOrderChanged", () => {
  it("returns false when visible order is unchanged", () => {
    expect(
      hasVisibleOrderChanged({
        currentOrder: ["a", "b", "c", "d"],
        reorderedVisibleKeys: ["a", "b", "c"],
      }),
    ).toBe(false);
  });

  it("returns true when visible items are reordered", () => {
    expect(
      hasVisibleOrderChanged({
        currentOrder: ["a", "b", "c", "d"],
        reorderedVisibleKeys: ["b", "a", "c"],
      }),
    ).toBe(true);
  });

  it("returns true when a visible key is missing from current order", () => {
    expect(
      hasVisibleOrderChanged({
        currentOrder: ["a", "b"],
        reorderedVisibleKeys: ["a", "c"],
      }),
    ).toBe(true);
  });
});

describe("mergeWithRemainder", () => {
  it("appends non-visible stored keys after reordered visible keys", () => {
    expect(
      mergeWithRemainder({
        currentOrder: ["a", "x", "b", "y"],
        reorderedVisibleKeys: ["b", "a"],
      }),
    ).toEqual(["b", "a", "x", "y"]);
  });

  it("keeps unknown current keys when no visible keys are reordered", () => {
    expect(
      mergeWithRemainder({
        currentOrder: ["stale", "hidden"],
        reorderedVisibleKeys: [],
      }),
    ).toEqual(["stale", "hidden"]);
  });
});

describe("mergeIntoVisibleSlots", () => {
  it("keeps rows hidden between visible ones in their slots", () => {
    // w8 and w9 sit behind Show more while the open w10 stays visible after them.
    expect(
      mergeIntoVisibleSlots({
        currentOrder: ["w1", "w2", "w3", "w8", "w9", "w10"],
        reorderedVisibleKeys: ["w2", "w1", "w3", "w10"],
      }),
    ).toEqual(["w2", "w1", "w3", "w8", "w9", "w10"]);
  });

  it("puts visible rows the stored order does not know after the last visible slot", () => {
    expect(
      mergeIntoVisibleSlots({
        currentOrder: ["a", "b", "hidden"],
        reorderedVisibleKeys: ["new", "b", "a"],
      }),
    ).toEqual(["new", "b", "a", "hidden"]);
  });
});
