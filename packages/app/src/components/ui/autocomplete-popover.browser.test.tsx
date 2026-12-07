import React, { act, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { PortalProvider } from "@gorhom/portal";
import { View } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaInsetsContext, SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RetainedPanel } from "@/components/retained-panel";
import { KeyboardShiftProvider } from "@/keyboard/shift";
import { WindowLayoutProvider, WindowLayoutSurface } from "@/window-layout";
import type { AutocompleteOption } from "./autocomplete";
import { AutocompletePopover } from "./autocomplete-popover";
import { FloatingPanelPortalHost } from "./floating-panel-portal";

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => vi.stubGlobal("React", React));

/**
 * The popover must paint its first frame at its place. On native, Reanimated computes a style's
 * first value when its hook first runs and sends later values after the mounting commit, which
 * native paints: a bound computed while the popover was closed hung the popover over the composer
 * for a frame on every open. The frame now mounts only with a measured anchor. This suite runs the
 * web frame; the native frame was checked frame by frame on Android.
 */

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
// The composer rests on the dock's bottom edge and grows upward, as in the app.
const COMPOSER_BOTTOM = 124;
const OFFSET_FROM_ANCHOR = 12;
const OPTIONS: AutocompleteOption[] = ["help", "hello", "history"].map((name) => ({
  id: name,
  label: `/${name}`,
  icon: "command",
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const SCREEN_STYLE = { width: 390, height: 844 };
const styleCache = new Map<string, object>();
function cachedStyle<T extends object>(key: string, create: () => T): T {
  const cached = styleCache.get(key);
  if (cached) return cached as T;
  const style = create();
  styleCache.set(key, style);
  return style;
}
function composerStyle(width: number): object {
  return cachedStyle(`composer:${width}`, () => ({
    position: "absolute" as const,
    bottom: COMPOSER_BOTTOM,
    left: 16,
    width,
  }));
}
function inputStyle(height: number): object {
  return cachedStyle(`input:${height}`, () => ({ height }));
}
function ignoreSelection(): void {}

function Providers({ children }: { children: ReactNode }): ReactNode {
  return (
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <KeyboardProvider>
        <KeyboardShiftProvider>
          <PortalProvider>{children}</PortalProvider>
        </KeyboardShiftProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

interface ScreenProps {
  visible: boolean;
  panelActive?: boolean;
  inputHeight?: number;
  composerWidth?: number;
  options?: AutocompleteOption[];
  /** Counted up from the best match, which is the last option. */
  selectedFromBest?: number;
}

function Screen({
  visible,
  panelActive = true,
  inputHeight = 120,
  composerWidth = 358,
  options = OPTIONS,
  selectedFromBest = 0,
}: ScreenProps): ReactNode {
  return (
    <Providers>
      <RetainedPanel active={panelActive}>
        <View style={SCREEN_STYLE}>
          <View style={composerStyle(composerWidth)}>
            <AutocompletePopover
              visible={visible}
              options={options}
              selectedIndex={options.length - 1 - selectedFromBest}
              onSelect={ignoreSelection}
            >
              <View testID="composer-input" style={inputStyle(inputHeight)} />
            </AutocompletePopover>
          </View>
          <FloatingPanelPortalHost />
        </View>
      </RetainedPanel>
    </Providers>
  );
}

function render(node: ReactNode): void {
  if (!container) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }
  act(() => root?.render(node));
}

/** Commits a change to the screen synchronously and lets the browser paint it. */
async function changeAndPaint(node: ReactNode): Promise<void> {
  flushSync(() => root?.render(node));
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.addEventListener("message", () => resolve(), { once: true });
      channel.port1.start();
      channel.port2.postMessage(null);
    });
  });
}

function rectOf(testID: string): DOMRect | null {
  return document.querySelector(`[data-testid="${testID}"]`)?.getBoundingClientRect() ?? null;
}

/** Where the popover sits against the composer, or null when it is not painted. */
function placementAgainstComposer(): { gap: number; x: number; width: number } | null {
  const popover = rectOf("composer-autocomplete-popover");
  const composer = rectOf("composer-input");
  if (!popover || !composer) return null;
  return {
    gap: Math.round(composer.top - popover.bottom),
    x: Math.round(popover.x - composer.x),
    width: Math.round(popover.width - composer.width),
  };
}

async function openSettled(props: Omit<ScreenProps, "visible"> = {}): Promise<void> {
  render(<Screen visible={false} {...props} />);
  render(<Screen visible {...props} />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(placementAgainstComposer()).toEqual({ gap: OFFSET_FROM_ANCHOR, x: 0, width: 0 });
}

/** Every max-height the popover's frame has held, starting with the one it mounted with. */
function recordPopoverMaxHeights(): { values: string[]; stop: () => void } {
  const values: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          const popover = node.matches('[data-testid="composer-autocomplete-popover"]')
            ? node
            : node.querySelector<HTMLElement>('[data-testid="composer-autocomplete-popover"]');
          // The attribute records below carry what the style was before each change; this
          // carries the style at insertion when nothing changed it afterwards.
          if (popover && values.length === 0) values.push(popover.style.maxHeight);
        }
      }
      if (
        record.type === "attributes" &&
        record.target instanceof HTMLElement &&
        record.target.dataset.testid === "composer-autocomplete-popover"
      ) {
        const before = /max-height:\s*([^;]+)/.exec(record.oldValue ?? "")?.[1]?.trim() ?? "";
        if (values.length <= 1) values.splice(0, values.length, before);
        values.push(record.target.style.maxHeight);
      }
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["style"],
    attributeOldValue: true,
  });
  return { values, stop: () => observer.disconnect() };
}

async function waitForPopover(): Promise<HTMLElement> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const popover = document.querySelector<HTMLElement>(
      '[data-testid="composer-autocomplete-popover"]',
    );
    if (popover) return popover;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("The popover did not open");
}

it("opens with its height bound instead of the bound it had while closed", async () => {
  // The composer mounts first and opens the popover later, as typing `/` does.
  render(<Screen visible={false} />);
  const recording = recordPopoverMaxHeights();
  render(<Screen visible />);
  const popover = await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 200));
  recording.stop();

  const settled = popover.style.maxHeight;
  expect(Number.parseFloat(settled)).toBeGreaterThan(0);
  expect(recording.values[0]).toBe(settled);
});

/**
 * The popover lives in a portal and copies the composer's rect. A copy taken after the composer's
 * layout paints the composer at its new size against the popover's old place: the popover overlapped
 * a composer that grew a line, floated above one that shrank, and kept the old width after a resize.
 */
it("moves with the composer in the frame the composer grows", async () => {
  await openSettled();
  await changeAndPaint(<Screen visible inputHeight={160} />);
  expect(placementAgainstComposer()).toEqual({ gap: OFFSET_FROM_ANCHOR, x: 0, width: 0 });
});

it("follows the composer down when its text clears before the popover closes", async () => {
  // The input relayouts on the cleared text before the autocomplete hides the popover.
  await openSettled({ inputHeight: 160 });
  await changeAndPaint(<Screen visible inputHeight={120} />);
  expect(placementAgainstComposer()).toEqual({ gap: OFFSET_FROM_ANCHOR, x: 0, width: 0 });
});

it("matches the composer's width in the frame the composer resizes", async () => {
  await openSettled();
  await changeAndPaint(<Screen visible composerWidth={240} />);
  expect(placementAgainstComposer()).toEqual({ gap: OFFSET_FROM_ANCHOR, x: 0, width: 0 });
});

/**
 * A retained workspace stays mounted while another route shows. A popover left open there tracked a
 * composer it could not measure, and on native stopped following the composer after the user came
 * back.
 */
it("closes while its retained panel is hidden and reopens in place when it shows again", async () => {
  await openSettled();
  render(<Screen visible panelActive={false} />);
  expect(rectOf("composer-autocomplete-popover")).toBeNull();
  render(<Screen visible />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(placementAgainstComposer()).toEqual({ gap: OFFSET_FROM_ANCHOR, x: 0, width: 0 });
});

/** As many commands as a workspace with skills installed lists; the best match is last. */
function commandOptions(prefix: string, count: number, section?: string): AutocompleteOption[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${count - index}`,
    label: `/${prefix}-${count - index}`,
    icon: "skill" as const,
    description: `Description of ${prefix} ${count - index}`,
    tag: "Skill",
    section,
  }));
}

const LIST_PADDING_AND_BORDER = 5;
const ROW_HEIGHT_AT_LEAST = 36;

/** How far the best match's row sits above the popover's bottom edge, or null when not painted. */
function bestMatchAgainstPopoverBottom(label: string): number | null {
  const popover = rectOf("composer-autocomplete-popover");
  const row = document.querySelector(`[aria-label^="${label},"]`)?.getBoundingClientRect();
  if (!popover) return null;
  if (!row) return Number.NaN;
  return Math.round(popover.bottom - row.bottom);
}

/** Samples a reading after every paint until stopped. */
function recordPaintedFrames<T>(read: () => T): { frames: T[]; stop: () => void } {
  const frames: T[] = [];
  let running = true;
  const channel = new MessageChannel();
  channel.port1.addEventListener("message", () => {
    if (running) frames.push(read());
  });
  channel.port1.start();
  const tick = (): void => {
    if (!running) return;
    channel.port2.postMessage(null);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return {
    frames,
    stop: () => {
      running = false;
    },
  };
}

/**
 * The list is longer than the popover and reads upward from its best match, which sits against the
 * bottom edge. Scrolling there after the list mounted painted the list at its old offset first: a
 * few pixels short on open, a different stretch of the list when the results changed.
 */
it("paints a long list with its best match against the bottom from the first frame", async () => {
  const options = commandOptions("skill", 100);
  render(<Screen visible={false} options={options} />);
  const recording = recordPaintedFrames(() => bestMatchAgainstPopoverBottom("/skill-1"));
  render(<Screen visible options={options} />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));
  recording.stop();

  const painted = recording.frames.filter((frame) => frame !== null);
  expect(painted.length).toBeGreaterThan(0);
  expect([...new Set(painted)]).toEqual([LIST_PADDING_AND_BORDER]);
});

it("keeps the best match against the bottom in the frame the results change", async () => {
  const all = commandOptions("skill", 100);
  const fewer = all.filter((_, index) => index % 3 === 0);
  render(<Screen visible={false} options={all} />);
  render(<Screen visible options={all} />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));

  // Narrowing keeps `/skill-1` the best match; widening brings the rest back above it.
  const recording = recordPaintedFrames(() => bestMatchAgainstPopoverBottom("/skill-1"));
  await changeAndPaint(<Screen visible options={fewer} />);
  await new Promise((resolve) => setTimeout(resolve, 200));
  await changeAndPaint(<Screen visible options={all} />);
  await new Promise((resolve) => setTimeout(resolve, 300));
  recording.stop();

  expect([...new Set(recording.frames)]).toEqual([LIST_PADDING_AND_BORDER]);
});

function mountedRows(prefix = "skill"): Element[] {
  return [...document.querySelectorAll(`[aria-label^="/${prefix}-"]`)];
}

/**
 * Every result used to mount before the popover's first frame, so a workspace with a hundred
 * commands waited on a hundred rows to see six.
 */
it("mounts the rows nearest the composer first, however many results there are", async () => {
  const options = commandOptions("skill", 500);
  render(<Screen visible={false} options={options} />);
  const recording = recordPaintedFrames(() =>
    rectOf("composer-autocomplete-popover") ? mountedRows().length : null,
  );
  render(<Screen visible options={options} />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 100));
  recording.stop();

  const firstFrame = recording.frames.find((frame) => frame !== null);
  expect(firstFrame).toBeGreaterThan(0);
  expect(firstFrame).toBeLessThan(20);
  expect(bestMatchAgainstPopoverBottom("/skill-1")).toBe(LIST_PADDING_AND_BORDER);
});

/**
 * A list that had mounted its whole window kept that window for the next results, so narrowing a
 * long list to another long one waited on ten times the rows the popover shows.
 */
it("mounts the rows nearest the composer first when the results change", async () => {
  const commands = commandOptions("skill", 500);
  const matches = commandOptions("plugin", 300);
  render(<Screen visible={false} options={commands} />);
  render(<Screen visible options={commands} />);
  await waitForPopover();
  await expect.poll(() => mountedRows().length, { timeout: 3000 }).toBeGreaterThan(40);

  const recording = recordPaintedFrames(() => mountedRows("plugin").length);
  await changeAndPaint(<Screen visible options={matches} />);
  recording.stop();

  const firstFrame = recording.frames.find((count) => count > 0);
  expect(firstFrame).toBeLessThan(20);
  expect(bestMatchAgainstPopoverBottom("/plugin-1")).toBe(LIST_PADDING_AND_BORDER);
});

function scrollerOf(popover: HTMLElement): HTMLElement {
  const scroller = [...popover.querySelectorAll<HTMLElement>("*")].find(
    (element) =>
      element.scrollHeight > element.clientHeight + 1 &&
      ["auto", "scroll"].includes(getComputedStyle(element).overflowY),
  );
  if (!scroller) throw new Error("The list does not scroll");
  return scroller;
}

/**
 * Native paints a scroll command a frame or two after the rows it was meant for. A list that rests
 * against the composer only because script scrolled it there shows the rows somewhere else first,
 * so the composer's edge is where the list's scroll starts.
 */
it("rests against the composer where its scroll starts", async () => {
  const all = commandOptions("skill", 100);
  const fewer = all.filter((_, index) => index % 3 === 0);
  render(<Screen visible={false} options={all} />);
  render(<Screen visible options={all} />);
  const popover = await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(scrollerOf(popover).scrollTop).toBe(0);

  await changeAndPaint(<Screen visible options={fewer} />);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(scrollerOf(popover).scrollTop).toBe(0);

  await changeAndPaint(<Screen visible options={all} />);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(scrollerOf(popover).scrollTop).toBe(0);
  expect(bestMatchAgainstPopoverBottom("/skill-1")).toBe(LIST_PADDING_AND_BORDER);
});

it("returns to the best match in the frame results arrive while the list is scrolled away", async () => {
  const all = commandOptions("skill", 100);
  const fewer = all.filter((_, index) => index % 3 === 0);
  render(<Screen visible={false} options={all} />);
  render(<Screen visible options={all} />);
  const popover = await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));
  scrollerOf(popover).scrollTop = 400;
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(bestMatchAgainstPopoverBottom("/skill-1")).not.toBe(LIST_PADDING_AND_BORDER);

  const recording = recordPaintedFrames(() => bestMatchAgainstPopoverBottom("/skill-1"));
  await changeAndPaint(<Screen visible options={fewer} />);
  await new Promise((resolve) => setTimeout(resolve, 200));
  recording.stop();

  expect([...new Set(recording.frames)]).toEqual([LIST_PADDING_AND_BORDER]);
});

/**
 * The composer hands over a new list on every keystroke and every refetch, often holding the results
 * it already showed. Starting over for those returned a list the user had scrolled to its rest.
 */
it("keeps its place when the same results arrive again", async () => {
  const options = commandOptions("skill", 100);
  render(<Screen visible={false} options={options} />);
  render(<Screen visible options={options} />);
  const popover = await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));
  scrollerOf(popover).scrollTop = 400;
  await new Promise((resolve) => setTimeout(resolve, 200));
  const scrolledAway = bestMatchAgainstPopoverBottom("/skill-1");
  expect(scrolledAway).not.toBe(LIST_PADDING_AND_BORDER);

  const recording = recordPaintedFrames(() => bestMatchAgainstPopoverBottom("/skill-1"));
  await changeAndPaint(<Screen visible options={commandOptions("skill", 100)} />);
  await new Promise((resolve) => setTimeout(resolve, 200));
  recording.stop();

  expect([...new Set(recording.frames)]).toEqual([scrolledAway]);
});

/** Whether the row is wholly inside the popover's box. */
function isRowInView(label: string): boolean {
  const popover = rectOf("composer-autocomplete-popover");
  const row = document.querySelector(`[aria-label^="${label},"]`)?.getBoundingClientRect();
  if (!popover || !row) return false;
  return row.top >= popover.top - 0.5 && row.bottom <= popover.bottom + 0.5;
}

it("reveals the row the arrow keys select, including across the wrap to the far end", async () => {
  const options = commandOptions("skill", 100);
  render(<Screen visible={false} options={options} />);
  render(<Screen visible options={options} />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));

  for (const selectedFromBest of [1, 5, 6, 7, 12, 6, 0, 99, 98, 93, 0]) {
    render(<Screen visible options={options} selectedFromBest={selectedFromBest} />);
    // Rows beyond the mounted ones come into view as they mount.
    await expect
      .poll(() => [selectedFromBest, isRowInView(`/skill-${selectedFromBest + 1}`)], {
        timeout: 3000,
      })
      .toEqual([selectedFromBest, true]);
  }
  await expect.poll(() => bestMatchAgainstPopoverBottom("/skill-1")).toBe(LIST_PADDING_AND_BORDER);
});

/** The composer grew until the space above it holds fewer rows than the popover was showing. */
it("keeps the selected row in view when the popover gets shorter", async () => {
  const options = commandOptions("skill", 100);
  render(<Screen visible={false} options={options} />);
  render(<Screen visible options={options} />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));
  // Beyond the rows the popover opened with, so it came into view at the popover's top edge.
  render(<Screen visible options={options} selectedFromBest={7} />);
  await expect.poll(() => isRowInView("/skill-8"), { timeout: 3000 }).toBe(true);
  const height = rectOf("composer-autocomplete-popover")!.height;

  render(<Screen visible options={options} selectedFromBest={7} inputHeight={560} />);
  await expect
    .poll(() => rectOf("composer-autocomplete-popover")!.height, { timeout: 3000 })
    .toBeLessThan(height - ROW_HEIGHT_AT_LEAST);
  await expect.poll(() => isRowInView("/skill-8"), { timeout: 3000 }).toBe(true);
});

/** The label of the row at the top of the popover's box. */
function topRowInView(): string | null {
  const popover = rectOf("composer-autocomplete-popover");
  if (!popover) return null;
  const rows = mountedRows()
    .map((row) => ({ rect: row.getBoundingClientRect(), label: row.getAttribute("aria-label") }))
    .filter(({ rect }) => rect.top >= popover.top - 0.5 && rect.bottom <= popover.bottom + 0.5)
    .toSorted((a, b) => a.rect.top - b.rect.top);
  return rows[0]?.label?.split(",")[0] ?? null;
}

/**
 * The far end of a long list is not mounted while the list rests against the composer. Scrolling to
 * it as rows mounted painted the list at several places on the way.
 */
it("jumps between the two ends in one frame when the arrow keys wrap", async () => {
  const options = commandOptions("skill", 100);
  render(<Screen visible={false} options={options} />);
  render(<Screen visible options={options} />);
  await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const restingAtComposer = topRowInView();

  const toFarEnd = recordPaintedFrames(topRowInView);
  await changeAndPaint(<Screen visible options={options} selectedFromBest={99} />);
  await new Promise((resolve) => setTimeout(resolve, 400));
  toFarEnd.stop();
  expect([...new Set(toFarEnd.frames)]).toEqual(["/skill-100"]);
  expect(isRowInView("/skill-100")).toBe(true);

  const toComposer = recordPaintedFrames(topRowInView);
  await changeAndPaint(<Screen visible options={options} selectedFromBest={0} />);
  await new Promise((resolve) => setTimeout(resolve, 400));
  toComposer.stop();
  expect([...new Set(toComposer.frames)]).toEqual([restingAtComposer]);
  expect(bestMatchAgainstPopoverBottom("/skill-1")).toBe(LIST_PADDING_AND_BORDER);
});

it("scrolls towards rows further from the composer when the wheel turns up", async () => {
  const options = commandOptions("skill", 100);
  render(<Screen visible={false} options={options} />);
  render(<Screen visible options={options} />);
  const popover = await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 300));

  const row = document.querySelector('[aria-label^="/skill-1,"]');
  row?.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 200));

  // The best match moved down, out of the popover, by the distance the wheel turned.
  expect(bestMatchAgainstPopoverBottom("/skill-1")).toBe(LIST_PADDING_AND_BORDER - 120);
  expect(isRowInView("/skill-7")).toBe(true);
  expect(popover.getBoundingClientRect().bottom).toBe(rectOf("composer-input")!.top - 12);
});

const STATUS_BAR_INSETS = { top: 32, left: 0, right: 0, bottom: 0 };
const SURFACE_STYLE = { flex: 1 };
const COMPOSER_NEAR_TOP_STYLE = { position: "absolute" as const, top: 60, left: 16, width: 358 };

/**
 * A wide browser layout surface pads the status bar and gives its content a top inset of 0. The
 * root portal host sits outside that surface, against the window's top edge, so a composer inside
 * the surface that portals there still has to keep the popover below the status bar.
 */
function ComposerNearTop(): ReactNode {
  return (
    <View style={COMPOSER_NEAR_TOP_STYLE}>
      <AutocompletePopover
        visible
        options={OPTIONS}
        selectedIndex={OPTIONS.length - 1}
        onSelect={ignoreSelection}
      >
        <View testID="composer-input" style={inputStyle(40)} />
      </AutocompletePopover>
    </View>
  );
}

/** A composer near the top of a wide surface, portalling into the root host outside it. */
function WideSurfaceScreen(): ReactNode {
  return (
    <View style={SCREEN_STYLE}>
      <WindowLayoutSurface compact={false} style={SURFACE_STYLE}>
        <ComposerNearTop />
      </WindowLayoutSurface>
      <FloatingPanelPortalHost />
    </View>
  );
}

function WideSurfaceWindow(): ReactNode {
  return (
    <Providers>
      <SafeAreaInsetsContext.Provider value={STATUS_BAR_INSETS}>
        <WindowLayoutProvider>
          <RetainedPanel active>
            <WideSurfaceScreen />
          </RetainedPanel>
        </WindowLayoutProvider>
      </SafeAreaInsetsContext.Provider>
    </Providers>
  );
}

it("keeps its top below the status bar when it portals out of a wide layout surface", async () => {
  render(<WideSurfaceWindow />);
  const popover = await waitForPopover();
  await new Promise((resolve) => setTimeout(resolve, 200));

  const screenTop = container!.getBoundingClientRect().top;
  expect(popover.getBoundingClientRect().top - screenTop).toBeGreaterThanOrEqual(
    STATUS_BAR_INSETS.top,
  );
});

/** Projects fill the far end and three agents sit against the composer, each under a header. */
function sectionedOptions(): AutocompleteOption[] {
  return [...commandOptions("project", 40, "Projects"), ...commandOptions("agent", 3, "Agents")];
}

function headerRect(text: string): DOMRect | null {
  const header = [...document.querySelectorAll("div")].find(
    (element) => element.childElementCount === 0 && element.textContent === text,
  );
  return header?.getBoundingClientRect() ?? null;
}

function isHeaderInView(text: string): boolean {
  const popover = rectOf("composer-autocomplete-popover");
  const header = headerRect(text);
  if (!popover || !header) return false;
  return header.top >= popover.top - 0.5 && header.bottom <= popover.bottom + 0.5;
}

it("heads each section above its first row, with a divider between sections", async () => {
  await openSettled({ options: sectionedOptions() });

  const agents = headerRect("Agents");
  const agentRow = document.querySelector('[aria-label^="/agent-3,"]')?.getBoundingClientRect();
  const lastProjectRow = document
    .querySelector('[aria-label^="/project-1,"]')
    ?.getBoundingClientRect();
  expect(isHeaderInView("Agents")).toBe(true);
  expect(agents!.bottom).toBeLessThanOrEqual(agentRow!.top + 0.5);
  expect(agents!.top).toBeGreaterThanOrEqual(lastProjectRow!.bottom - 0.5);
  // The nearest rows still rest against the popover's bottom edge, under their header.
  await expect.poll(() => bestMatchAgainstPopoverBottom("/agent-1")).toBe(LIST_PADDING_AND_BORDER);
});

it("draws no header for options without a section", async () => {
  await openSettled({ options: commandOptions("agent", 3) });

  expect(headerRect("Agents")).toBeNull();
  expect(headerRect("Projects")).toBeNull();
});

it("never selects a header, and reveals the row with its header at both ends", async () => {
  const options = sectionedOptions();
  await openSettled({ options });

  for (const selectedFromBest of [2, 3, 42, 0]) {
    render(<Screen visible options={options} selectedFromBest={selectedFromBest} />);
    const row = options[options.length - 1 - selectedFromBest];
    await expect
      .poll(() => [selectedFromBest, isRowInView(row.label)], { timeout: 3000 })
      .toEqual([selectedFromBest, true]);
  }
  // At the far end the first project row shows with its header.
  render(<Screen visible options={options} selectedFromBest={42} />);
  await expect.poll(() => isHeaderInView("Projects"), { timeout: 3000 }).toBe(true);
  const header = [...document.querySelectorAll("div")].find(
    (element) => element.childElementCount === 0 && element.textContent === "Projects",
  );
  expect(header?.closest("[aria-label]")).toBeNull();
});

function leafText(text: string): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>("div")].find(
      (element) => element.childElementCount === 0 && element.textContent === text,
    ) ?? null
  );
}

it("shows trailing text muted at the right edge, and a tag in its place when both are given", async () => {
  const withTime = { ...commandOptions("agent", 1)[0], tag: undefined, trailingText: "2h" };
  const withBoth = { ...commandOptions("other", 1)[0], trailingText: "5m" };
  const without = { ...commandOptions("plain", 1)[0], tag: undefined };
  await openSettled({ options: [without, withBoth, withTime] });

  const time = leafText("2h");
  const description = leafText("Description of agent 1");
  expect(time).not.toBeNull();
  expect(getComputedStyle(time!).color).toBe(getComputedStyle(description!).color);
  const popover = rectOf("composer-autocomplete-popover")!;
  expect(Math.round(popover.right - time!.getBoundingClientRect().right)).toBeLessThanOrEqual(16);

  expect(leafText("Skill")).not.toBeNull();
  expect(leafText("5m")).toBeNull();
  const plainRow = document.querySelector('[aria-label^="/plain-1,"]')!;
  expect(plainRow.textContent).toBe("/plain-1Description of plain 1");
});

it("shows a command by its name and names it with its slash to a screen reader", async () => {
  const command: AutocompleteOption = {
    id: "review",
    label: "review",
    accessibilityLabel: "/review",
    icon: "skill",
    description: "Review changes",
  };
  await openSettled({ options: [command] });

  const row = document.querySelector('[aria-label="/review, Review changes"]');
  expect(row?.textContent).toBe("reviewReview changes");
});

/** Profiles far away, then projects, then eight agents against the composer: a bare `$`. */
function overflowingSectionedOptions(): AutocompleteOption[] {
  return [
    ...commandOptions("profile", 2, "Profiles"),
    ...commandOptions("project", 3, "Projects"),
    ...commandOptions("agent", 8, "Agents"),
  ];
}

function pinnedSection(): string | null {
  return (
    document.querySelector('[data-testid="composer-autocomplete-pinned-section"]')?.textContent ??
    null
  );
}

it("pins the visible rows' section and names the sections beyond when the header is out of view", async () => {
  const options = overflowingSectionedOptions();
  await openSettled({ options });
  await expect.poll(pinnedSection).toBe("Agents · Projects · Profiles");

  // Arrowing up into the projects scrolls them to the far edge; their header is still above.
  render(<Screen visible options={options} selectedFromBest={8} />);
  await expect.poll(pinnedSection, { timeout: 3000 }).toBe("Projects · Profiles");
});

it("shows no pinned section when the list fits or has no sections", async () => {
  await openSettled({ options: commandOptions("agent", 3, "Agents") });
  expect(pinnedSection()).toBeNull();
  expect(headerRect("Agents")).not.toBeNull();
});

it("shows no pinned section for options without sections", async () => {
  await openSettled({ options: commandOptions("skill", 30) });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(pinnedSection()).toBeNull();
});

const LONG_TITLE = "An agent title that runs to eighty characters, long enough to need an ellipsis";
const LONG_DETAILS =
  "feat/a-very-long-branch-name · a-workspace-name-that-goes-on · a-project-name-that-also-goes-on-and-on";

function rowHeight(label: string): number {
  return document.querySelector(`[aria-label^="${label}"]`)?.getBoundingClientRect().height ?? 0;
}

function isTruncated(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  return style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap";
}

function isWithinPopover(element: HTMLElement): boolean {
  const popover = rectOf("composer-autocomplete-popover")!;
  const box = element.getBoundingClientRect();
  return box.left >= popover.left && box.right <= popover.right;
}

it("keeps a long agent row on one line with its time and Running badge whole at the right edge", async () => {
  const base = { icon: "model" as const, description: LONG_DETAILS, section: "Agents" };
  await openSettled({
    options: [
      { ...base, id: "t", label: LONG_TITLE, trailingText: "2h" },
      { ...base, id: "r", label: `${LONG_TITLE} two`, tag: "Running" },
      { ...base, id: "s", label: "Short", trailingText: "now" },
    ],
  });

  const short = rowHeight("Short");
  // A glyph from a fallback font can add a pixel; a wrapped line adds a whole line.
  expect(rowHeight(LONG_TITLE)).toBeLessThanOrEqual(short + 2);
  expect(rowHeight(`${LONG_TITLE} two`)).toBeLessThanOrEqual(short + 2);
  const label = leafText(LONG_TITLE)!;
  expect(isTruncated(label)).toBe(true);
  expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  for (const text of ["2h", "Running", "now"]) {
    const element = leafText(text)!;
    expect(isWithinPopover(element)).toBe(true);
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
  }
});

it("keeps a model row with a long name, details and provider tag on one line", async () => {
  const tag = "Anthropic Claude Code";
  await openSettled({
    options: [
      {
        id: "m",
        icon: "model",
        label: LONG_TITLE,
        description: LONG_DETAILS,
        tag,
        section: "Models",
      },
      { id: "s", icon: "model", label: "Short", tag: "Mock", section: "Models" },
    ],
  });

  expect(rowHeight(LONG_TITLE)).toBeLessThanOrEqual(rowHeight("Short") + 2);
  const badge = leafText(tag)!;
  expect(isWithinPopover(badge)).toBe(true);
  expect(badge.scrollWidth).toBeLessThanOrEqual(badge.clientWidth);
});

it("never lets a provider tag outgrow its row", async () => {
  await openSettled({
    options: [
      {
        id: "m",
        icon: "model",
        label: LONG_TITLE,
        tag: "A Provider With A Very Long Display Name Indeed",
        section: "Models",
      },
    ],
  });

  const badge = leafText("A Provider With A Very Long Display Name Indeed")!;
  const row = document.querySelector(`[aria-label^="${LONG_TITLE}"]`)!;
  expect(badge.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    row.getBoundingClientRect().left,
  );
  expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(
    rectOf("composer-autocomplete-popover")!.right,
  );
  const clip = badge.closest<HTMLElement>("div[style*='overflow']")!;
  expect(clip.getBoundingClientRect().right).toBeLessThanOrEqual(
    rectOf("composer-autocomplete-popover")!.right,
  );
});

it("keeps the pinned line with all five sections on one line, ellipsized when it does not fit", async () => {
  const sections = ["Профили", "Модели", "Агенты", "Рабочие пространства", "Проекты"];
  const options = sections.toReversed().flatMap((section) => commandOptions(section, 6, section));
  await openSettled({ options });

  await expect.poll(pinnedSection).toContain("Профили");
  const pinned = document.querySelector<HTMLElement>(
    '[data-testid="composer-autocomplete-pinned-section"]',
  )!;
  const text = pinned.querySelector<HTMLElement>("div, span") ?? pinned;
  expect(isTruncated(text)).toBe(true);
  const fontSize = Number.parseFloat(getComputedStyle(text).fontSize);
  expect(text.getBoundingClientRect().height).toBeLessThan(fontSize * 2);
  expect(isWithinPopover(pinned)).toBe(true);
});

it("draws each section header, in the longest translation, on one line", async () => {
  const headers = [
    "エージェント",
    "Рабочие пространства",
    "プロジェクト",
    "ملفات التعريف",
    "النماذج",
  ];
  await openSettled({ options: headers.flatMap((h) => commandOptions(h, 1, h)) });

  const shortHeader = headerRect("エージェント")!.height;
  for (const header of headers) {
    const box = headerRect(header);
    if (box) expect(box.height).toBe(shortHeader);
  }
});
