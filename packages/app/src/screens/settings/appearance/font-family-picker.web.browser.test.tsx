import React, { useCallback, useState } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { ToastProvider } from "@/contexts/toast-context";
import { FontFamilyPicker } from "./font-family-picker.web";

const SAMPLE_FAMILIES = [
  "Fira Code",
  "Foo (Bar)",
  "Georgia",
  "JetBrains Mono",
  "Menlo",
  "sans-serif",
];

function PickerHarness({
  defaultFamily = "Fira Code",
  initialSelected = "",
  requireMonospace = false,
  onSelectSpy,
}: {
  defaultFamily?: string;
  initialSelected?: string;
  requireMonospace?: boolean;
  onSelectSpy?: (family: string) => void;
}) {
  const [selected, setSelected] = useState(initialSelected);
  const handleSelect = useCallback(
    (family: string) => {
      setSelected(family);
      onSelectSpy?.(family);
    },
    [onSelectSpy],
  );

  return (
    <ToastProvider>
      <CoreRegistriesProvider>
        <FontFamilyPicker
          title="Code font"
          accessibilityLabel="Code font family"
          defaultFamily={defaultFamily}
          selectedFamily={selected}
          families={SAMPLE_FAMILIES}
          requireMonospace={requireMonospace}
          onSelect={handleSelect}
        />
      </CoreRegistriesProvider>
    </ToastProvider>
  );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

describe("FontFamilyPicker (web)", () => {
  afterEach(() => {
    cleanup();
  });

  it("opens a searchable dropdown, previews rows in their own font, and selects fonts", async () => {
    const onSelectSpy = vi.fn();
    const { getByRole } = render(<PickerHarness onSelectSpy={onSelectSpy} />);

    const trigger = getByRole("button", { name: "Code font family: Fira Code" });
    await userEvent.click(trigger);
    await nextFrame();
    await nextFrame();

    const listbox = document.querySelector<HTMLElement>('[role="listbox"]');
    expect(listbox).toBeTruthy();

    // Every font option carries data-pfont-preview and renders in its own fontFamily.
    const previewNodes = Array.from(listbox!.querySelectorAll<HTMLElement>("[data-pfont-preview]"));
    expect(previewNodes.length).toBeGreaterThan(0);
    const georgiaPreview = previewNodes.find((node) => node.textContent === "Georgia");
    expect(georgiaPreview).toBeTruthy();
    expect(getComputedStyle(georgiaPreview!).fontFamily).toContain("Georgia");

    const searchInput = document.querySelector<HTMLInputElement>(
      '[data-testid="combobox-desktop-container"] input',
    )!;
    expect(searchInput).toBeTruthy();

    await userEvent.fill(searchInput, "JetBrains");
    await nextFrame();

    const jetbrainsOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]'),
    ).find((node) => node.textContent?.includes("JetBrains Mono"));
    expect(jetbrainsOption).toBeTruthy();

    await userEvent.click(jetbrainsOption!);
    await nextFrame();

    expect(onSelectSpy).toHaveBeenCalledWith("JetBrains Mono");
    expect(getByRole("button", { name: "Code font family: JetBrains Mono" })).toBeTruthy();
  });

  it("rejects non-monospace fonts when requireMonospace is set and keeps the previous font", async () => {
    const onSelectSpy = vi.fn();
    const { getByRole } = render(
      <PickerHarness initialSelected="Menlo" requireMonospace onSelectSpy={onSelectSpy} />,
    );

    const trigger = getByRole("button", { name: "Code font family: Menlo" });
    await userEvent.click(trigger);
    await nextFrame();
    await nextFrame();

    const searchInput = document.querySelector<HTMLInputElement>(
      '[data-testid="combobox-desktop-container"] input',
    )!;
    await userEvent.fill(searchInput, "sans-serif");
    await nextFrame();

    const proportionalOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]'),
    ).find((node) => node.textContent?.includes("sans-serif"));
    expect(proportionalOption).toBeTruthy();

    await userEvent.click(proportionalOption!);
    await nextFrame();

    expect(onSelectSpy).not.toHaveBeenCalled();
    expect(getByRole("button", { name: "Code font family: Menlo" })).toBeTruthy();
  });

  it("resets to empty string when choosing the default font option", async () => {
    const onSelectSpy = vi.fn();
    const { getByRole } = render(
      <PickerHarness defaultFamily="Fira Code" initialSelected="Menlo" onSelectSpy={onSelectSpy} />,
    );

    await userEvent.click(getByRole("button", { name: "Code font family: Menlo" }));
    await nextFrame();
    await nextFrame();

    const defaultOption = document.querySelector<HTMLElement>('[role="option"]');
    expect(defaultOption?.textContent).toContain("Fira Code");
    expect(defaultOption?.textContent).toContain("default");

    await userEvent.click(defaultOption!);
    await nextFrame();

    expect(onSelectSpy).toHaveBeenCalledWith("");
    expect(getByRole("button", { name: "Code font family: Fira Code" })).toBeTruthy();
  });

  it("matches a quoted selectedFamily against the unquoted list entry without duplicating it", async () => {
    const { getByRole } = render(<PickerHarness initialSelected='"Foo (Bar)"' />);

    await userEvent.click(getByRole("button", { name: "Code font family: Foo (Bar)" }));
    await nextFrame();
    await nextFrame();

    const matchingOptions = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]'),
    ).filter((node) => node.textContent === "Foo (Bar)");
    expect(matchingOptions).toHaveLength(1);
    expect(matchingOptions[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps popover height stable while filtering and leaves Home/End to the search input", async () => {
    const { getByRole } = render(<PickerHarness />);

    await userEvent.click(getByRole("button", { name: "Code font family: Fira Code" }));
    await nextFrame();
    await nextFrame();

    const popup = document.querySelector<HTMLElement>(
      '[data-testid="combobox-desktop-container"]',
    )!;
    const initialHeight = popup.getBoundingClientRect().height;

    const searchInput = document.querySelector<HTMLInputElement>(
      '[data-testid="combobox-desktop-container"] input',
    )!;
    await userEvent.fill(searchInput, "zzz-no-match");
    await nextFrame();

    expect(popup.getBoundingClientRect().height).toBeCloseTo(initialHeight, 0);

    await userEvent.fill(searchInput, "o");
    await nextFrame();

    const activeBeforeEnd = searchInput.getAttribute("aria-activedescendant");
    await userEvent.keyboard("{End}");
    await nextFrame();
    expect(searchInput.getAttribute("aria-activedescendant")).toBe(activeBeforeEnd);
  });
});
