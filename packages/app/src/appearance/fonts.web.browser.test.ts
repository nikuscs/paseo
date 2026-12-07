import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_UI_FONT_STACK } from "@/styles/theme";
import {
  displayFontFamily,
  formatCssFontFamilies,
  isFontFamilyAvailable,
  isMonospaceFamily,
  queryInstalledFontFamilies,
  quoteFontFamilyName,
  resetFontEnumerationForTests,
} from "./fonts.web";

const originalQueryLocalFonts = (window as { queryLocalFonts?: unknown }).queryLocalFonts;

function setQueryLocalFonts(fn: unknown): void {
  Object.defineProperty(window, "queryLocalFonts", {
    configurable: true,
    writable: true,
    value: fn,
  });
}

describe("appearance fonts (web)", () => {
  afterEach(() => {
    setQueryLocalFonts(originalQueryLocalFonts);
    resetFontEnumerationForTests();
  });

  it("quotes multi-word font names and preserves plain identifiers", () => {
    expect(quoteFontFamilyName("Menlo")).toBe("Menlo");
    expect(quoteFontFamilyName("Fira Code")).toBe('"Fira Code"');
    expect(quoteFontFamilyName("'Fira Code'")).toBe("'Fira Code'");
    expect(formatCssFontFamilies("Fira Code, Menlo")).toBe('"Fira Code", Menlo');
  });

  it("routes synthetic Apple labels to their own preview stacks", () => {
    expect(displayFontFamily("SF Pro")).toBe(DEFAULT_UI_FONT_STACK);
    expect(displayFontFamily("SF Mono")).toContain('"SF Mono"');
    expect(displayFontFamily("SF Mono")).not.toContain("Fira Code");
    expect(displayFontFamily("Fira Code")).toBe('"Fira Code"');
  });

  it("distinguishes generic families from uninstalled font names", () => {
    expect(isFontFamilyAvailable("monospace")).toBe(true);
    expect(isFontFamilyAvailable("NonExistentPaseoFont_12345")).toBe(false);
  });

  it("distinguishes monospace from proportional fonts via canvas metrics", () => {
    expect(isMonospaceFamily("monospace")).toBe(true);
    expect(isMonospaceFamily("sans-serif")).toBe(false);
  });

  it("deduplicates, drops dot-prefixed macOS faces, sorts, and caches queryLocalFonts()", async () => {
    const queryMock = vi.fn(async () => [
      { family: ".SF NS" },
      { family: "Menlo" },
      { family: "Fira Code" },
      { family: "Fira Code" },
      { family: "Arial" },
    ]);
    setQueryLocalFonts(queryMock);

    const first = await queryInstalledFontFamilies();
    expect(first).toEqual({
      status: "granted",
      families: ["Arial", "Fira Code", "Menlo"],
    });

    const second = await queryInstalledFontFamilies();
    expect(second).toBe(first);
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it("reports denied when queryLocalFonts throws or returns empty", async () => {
    setQueryLocalFonts(vi.fn(async () => []));
    expect(await queryInstalledFontFamilies()).toEqual({ status: "denied", families: [] });

    resetFontEnumerationForTests();
    setQueryLocalFonts(vi.fn(async () => Promise.reject(new DOMException("Denied"))));
    expect(await queryInstalledFontFamilies()).toEqual({ status: "denied", families: [] });
  });

  it("reports unsupported when queryLocalFonts is absent", async () => {
    setQueryLocalFonts(undefined);
    expect(await queryInstalledFontFamilies()).toEqual({ status: "unsupported", families: [] });
  });
});
