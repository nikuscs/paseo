import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  ComposerEditor,
  type ComposerEditorHandle,
  type ComposerEditorKeyDownEvent,
} from "./composer-editor.web";

interface MountedEditor {
  root: Root;
  container: HTMLDivElement;
  editorRef: React.MutableRefObject<ComposerEditorHandle | null>;
}

const mountedEditors: MountedEditor[] = [];

function mountEditor(options?: {
  initialValue?: string;
  onChangeText?: (text: string) => void;
  onKeyDown?: (event: ComposerEditorKeyDownEvent) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}): MountedEditor {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const editorRef = React.createRef<ComposerEditorHandle | null>();

  act(() => {
    root.render(
      <ComposerEditor
        ref={editorRef}
        initialValue={options?.initialValue ?? ""}
        onChangeText={options?.onChangeText}
        onKeyDown={options?.onKeyDown}
        onFocus={options?.onFocus}
        onBlur={options?.onBlur}
        placeholder="Ask anything"
        minHeight={46}
        maxHeight={160}
        testID="composer-tiptap"
      />,
    );
  });

  const mounted = { root, container, editorRef };
  mountedEditors.push(mounted);
  return mounted;
}

afterEach(() => {
  for (const mounted of mountedEditors.splice(0)) {
    act(() => mounted.root.unmount());
    mounted.container.remove();
  }
});

describe("ComposerEditor web (Tiptap)", () => {
  it("shows the placeholder on an empty editor", () => {
    const mounted = mountEditor();
    const dom = mounted.editorRef.current!.getNativeRef() as HTMLElement;
    const paragraph = dom.querySelector("p");
    expect(paragraph?.getAttribute("data-placeholder")).toBe("Ask anything");

    const placeholder = getComputedStyle(paragraph!, "::before");
    expect(placeholder.content).toBe('"Ask anything"');
    expect(Number.parseFloat(placeholder.height)).toBeGreaterThan(0);
  });

  // MessageInput's frame focus border reads isInputFocused, which only these callbacks set.
  it("reports focus and blur of the ProseMirror root to the frame", async () => {
    const events: string[] = [];
    const mounted = mountEditor({
      onFocus: () => events.push("focus"),
      onBlur: () => events.push("blur"),
    });
    const handle = mounted.editorRef.current!;
    const dom = handle.getNativeRef() as HTMLElement;

    await act(async () => {
      dom.focus();
    });
    await expect.poll(() => events).toEqual(["focus"]);

    await act(async () => {
      dom.blur();
    });
    await expect.poll(() => events).toEqual(["focus", "blur"]);
  });

  it("focuses the ProseMirror root, inserts inline badges, and serializes plain text", async () => {
    const changes: string[] = [];
    const mounted = mountEditor({
      initialValue: "Run /rev with #cod",
      onChangeText: (text) => changes.push(text),
    });

    const handle = mounted.editorRef.current!;
    const dom = handle.getNativeRef() as HTMLElement;
    expect(dom).toBeInstanceOf(HTMLElement);
    expect(dom.getAttribute("data-composer-input")).toBe("");

    await act(async () => {
      handle.focus();
    });
    expect(handle.isFocused()).toBe(true);
    expect(document.activeElement).toBe(dom);

    // Replace "/rev" (4..8) with a skill badge.
    await act(async () => {
      handle.insertBadge?.(
        { start: 4, end: 8 },
        { kind: "skill", label: "review", text: "/review" },
        false,
      );
    });
    expect(handle.getText()).toBe("Run /review with #cod");
    await expect
      .poll(
        () => mounted.container.querySelector('[data-testid="composer-badge-skill"]')?.textContent,
      )
      .toBe("review");

    // Replace "#cod" (17..21) with a model badge (with provider icon).
    await act(async () => {
      handle.insertBadge?.(
        { start: 17, end: 21 },
        {
          kind: "model",
          label: "GPT-5.4",
          text: "model:codex/gpt-5.4",
          provider: "codex",
        },
        true,
      );
    });
    expect(handle.getText()).toBe("Run /review with model:codex/gpt-5.4 ");
    await expect
      .poll(
        () => mounted.container.querySelector('[data-testid="composer-badge-model"]')?.textContent,
      )
      .toBe("GPT-5.4");
    expect(handle.getBadgeRanges?.()).toEqual([
      { start: 4, end: 11 },
      { start: 17, end: 36 },
    ]);
    expect(changes.at(-1)).toBe("Run /review with model:codex/gpt-5.4 ");
  });

  it("preserves badges across replaceText edits and re-hydrates known badges after reset", () => {
    const mounted = mountEditor({ initialValue: "Use /rev on foo" });
    const handle = mounted.editorRef.current!;

    act(() => {
      handle.insertBadge?.(
        { start: 4, end: 8 },
        { kind: "skill", label: "review", text: "/review" },
        false,
      );
    });
    expect(handle.getBadgeRanges?.()).toEqual([{ start: 4, end: 11 }]);

    // Surgical replaceText on untouched suffix keeps the live badge intact.
    act(() => {
      handle.replaceText("Use /review on bar");
    });
    expect(handle.getText()).toBe("Use /review on bar");
    expect(handle.getBadgeRanges?.()).toEqual([{ start: 4, end: 11 }]);

    // Reset clears while preserving focus, and restoring known draft text re-hydrates the badge.
    act(() => {
      handle.focus();
      handle.reset();
    });
    expect(handle.getText()).toBe("");
    expect(handle.getBadgeRanges?.()).toEqual([]);
    expect(handle.isFocused()).toBe(true);

    act(() => {
      handle.replaceText("Use /review on baz");
    });
    expect(handle.getText()).toBe("Use /review on baz");
    expect(handle.getBadgeRanges?.()).toEqual([{ start: 4, end: 11 }]);
  });

  it("routes keydown events cleanly without fake RN casts", () => {
    const keys: string[] = [];
    const mounted = mountEditor({
      initialValue: "hello",
      onKeyDown: (event) => {
        keys.push(event.key);
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
        }
      },
    });
    const dom = mounted.editorRef.current!.getNativeRef() as HTMLElement;

    act(() => {
      dom.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    expect(keys).toEqual(["Enter"]);
    expect(mounted.editorRef.current?.getText()).toBe("hello");
  });
});
