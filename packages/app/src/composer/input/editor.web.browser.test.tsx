import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { persistAttachmentFromBlob } from "@/attachments/service";
import type { AttachmentMetadata } from "@/attachments/types";
import { imageAttachmentBadge } from "@/composer/mentions";
import { ImageReferenceProvider } from "@/reference-chip";
import {
  ComposerEditor,
  type ComposerEditorHandle,
  type ComposerEditorKeyDownEvent,
} from "./editor.web";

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

function paste(mounted: MountedEditor, data: Record<string, string>): void {
  const clipboardData = new DataTransfer();
  for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value);
  const dom = mounted.editorRef.current!.getNativeRef() as HTMLElement;
  act(() => {
    mounted.editorRef.current!.focus();
    dom.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
  });
}

function mountAtEnd(initialValue: string): MountedEditor {
  const mounted = mountEditor({ initialValue });
  act(() => {
    mounted.editorRef.current!.setSelection({
      start: initialValue.length,
      end: initialValue.length,
    });
  });
  return mounted;
}

function createImageResolver(metadata: AttachmentMetadata) {
  return ({ ref }: { ref: string }) =>
    ref === metadata.id ? ({ kind: "local", metadata } as const) : null;
}

describe("ComposerEditor web paste", () => {
  it("keeps blank lines in pasted plain text", () => {
    const mounted = mountAtEnd("Notes: ");
    paste(mounted, { "text/plain": "first\r\n\r\nsecond\n\n\nthird" });
    expect(mounted.editorRef.current!.getText()).toBe("Notes: first\n\nsecond\n\n\nthird");
  });

  it("keeps every line of pasted code from HTML", () => {
    const mounted = mountAtEnd("");
    const code = "function add(a, b) {\n  return a + b;\n}";
    paste(mounted, { "text/plain": code, "text/html": `<pre><code>${code}</code></pre>` });
    expect(mounted.editorRef.current!.getText()).toBe(code);
  });

  it("pastes a single line inline", () => {
    const mounted = mountEditor({ initialValue: "ab" });
    act(() => {
      mounted.editorRef.current!.setSelection({ start: 1, end: 1 });
    });
    paste(mounted, { "text/plain": "XYZ" });
    expect(mounted.editorRef.current!.getText()).toBe("aXYZb");
  });

  it("turns a pasted tag into a badge", async () => {
    const mounted = mountAtEnd("See ");
    const tag = "[[project:/x/app|app]]";
    paste(mounted, { "text/plain": `${tag} now` });
    expect(mounted.editorRef.current!.getText()).toBe(`See ${tag} now`);
    expect(mounted.editorRef.current!.getBadgeRanges?.()).toEqual([
      { start: 4, end: 4 + tag.length },
    ]);
    await expect
      .poll(() => mounted.container.querySelector('[data-testid="composer-badge-project"]'))
      .not.toBeNull();
  });

  it("leaves a slice copied inside the editor to ProseMirror", () => {
    const mounted = mountAtEnd("");
    paste(mounted, {
      "text/plain": "one\n\ntwo",
      "text/html": '<p data-pm-slice="1 1 []">one</p><p>two</p>',
    });
    expect(mounted.editorRef.current!.getText()).toBe("one\ntwo");
  });

  it("inserts an inline image reference chip with a preview thumbnail at the cursor", async () => {
    const pngBytes = Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      ),
      (char) => char.charCodeAt(0),
    );
    const metadata: AttachmentMetadata = await persistAttachmentFromBlob({
      blob: new Blob([pngBytes], { type: "image/png" }),
      mimeType: "image/png",
      fileName: "cleanshot2025-xx.png",
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const editorRef = React.createRef<ComposerEditorHandle | null>();
    mountedEditors.push({ root, container, editorRef });

    const resolveImage = createImageResolver(metadata);

    act(() => {
      root.render(
        <ImageReferenceProvider resolve={resolveImage}>
          <ComposerEditor
            ref={editorRef}
            initialValue="check here this image"
            placeholder="Ask anything"
            minHeight={46}
            maxHeight={160}
            testID="composer-tiptap"
          />
        </ImageReferenceProvider>,
      );
    });

    const handle = editorRef.current!;
    const badge = imageAttachmentBadge(metadata);
    await act(async () => {
      handle.insertBadges?.({ start: 21, end: 21 }, [badge], {
        prependSpace: true,
        appendSpace: true,
      });
    });

    expect(handle.getText()).toBe(`check here this image ${badge.text} `);
    await expect
      .poll(() => container.querySelector('[data-testid="composer-badge-image"]')?.textContent)
      .toBe("cleanshot2025-xx.png");
    await expect
      .poll(() => container.querySelector('[data-testid="composer-badge-image-preview"] img'))
      .not.toBeNull();
  });

  it("ignores defaultPrevented paste events so image clipboard filenames are not double-pasted", () => {
    const mounted = mountAtEnd("check here ");
    const dom = mounted.editorRef.current!.getNativeRef() as HTMLElement;
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "CleanShot 2025-12-07.png");
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    event.preventDefault();

    act(() => {
      mounted.editorRef.current!.focus();
      dom.dispatchEvent(event);
    });

    expect(mounted.editorRef.current!.getText()).toBe("check here ");
  });

  it("handles inverted selection ranges in insertBadges", () => {
    const mounted = mountEditor({ initialValue: "check that image" });
    const handle = mounted.editorRef.current!;
    const badge = imageAttachmentBadge({
      id: "att-inv",
      fileName: "shot.png",
      mimeType: "image/png",
    });

    act(() => {
      handle.insertBadges?.({ start: 10, end: 6 }, [badge], {
        prependSpace: true,
        appendSpace: true,
      });
    });

    expect(handle.getText()).toBe(`check ${badge.text} image`);
  });
});
