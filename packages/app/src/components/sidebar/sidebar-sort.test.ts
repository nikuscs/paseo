import { describe, expect, it } from "vitest";
import {
  offeredSidebarSorts,
  resolveProjectSort,
  resolveSidebarSort,
  resolveUngroupedSortForHosts,
  resolveUngroupedSort,
} from "./sidebar-sort";

describe("sidebar sort", () => {
  it("offers each grouping its own sorts", () => {
    expect(offeredSidebarSorts("project")).toEqual([
      "manual",
      "name",
      "activity",
      "created",
      "lastPrompt",
      "ownMessage",
    ]);
    expect(offeredSidebarSorts("inbox")).toEqual(offeredSidebarSorts("project"));
    expect(offeredSidebarSorts("status")).toEqual([]);
    expect(offeredSidebarSorts("none")).toEqual([
      "created",
      "lastPrompt",
      "status",
      "statusChange",
    ]);
  });

  it("shows Created for a stored sort the grouping does not offer", () => {
    expect(resolveProjectSort("statusChange")).toBe("created");
    expect(resolveProjectSort("status")).toBe("created");
    expect(resolveUngroupedSort("manual")).toBe("created");
    expect(resolveUngroupedSort("name")).toBe("created");
  });

  it("keeps a stored sort the grouping offers", () => {
    expect(resolveProjectSort("manual")).toBe("manual");
    expect(resolveProjectSort("lastPrompt")).toBe("lastPrompt");
    expect(resolveProjectSort("ownMessage")).toBe("ownMessage");
    expect(resolveUngroupedSort("status")).toBe("status");
    expect(resolveUngroupedSort("statusChange")).toBe("statusChange");
    expect(resolveUngroupedSort("lastPrompt")).toBe("lastPrompt");
  });

  it("resolves no sort for status grouping", () => {
    expect(resolveSidebarSort("status", "lastPrompt")).toBeNull();
    expect(resolveSidebarSort("none", "manual")).toBe("created");
    expect(resolveSidebarSort("project", "statusChange")).toBe("created");
    expect(resolveSidebarSort("project", "status")).toBe("created");
  });

  it("gives the flat list no sort when its time sort needs times the hosts do not send", () => {
    expect(resolveUngroupedSortForHosts("created", false)).toBeUndefined();
    expect(resolveUngroupedSortForHosts("manual", false)).toBeUndefined();
    expect(resolveUngroupedSortForHosts("lastPrompt", false)).toBeUndefined();
    expect(resolveUngroupedSortForHosts("status", false)).toBe("status");
    expect(resolveUngroupedSortForHosts("statusChange", false)).toBe("statusChange");
    expect(resolveUngroupedSortForHosts("created", true)).toBe("created");
  });
});
