import { describe, expect, it } from "vitest";
import { Schema, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import {
  buildBadgeNodeJson,
  buildDocJsonFromPlainText,
  COMPOSER_BADGE_NODE_NAME,
  computeMinimalTextDiff,
  createBadgeMemory,
  getDocBadgeRanges,
  keyDownEventFromKeyPress,
  type EditorKeyPressEvent,
  pmPosToTextOffset,
  serializeDocText,
  textOffsetToPmPos,
} from "./editor-model";

const testSchema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*" },
    text: { group: "inline" },
    [COMPOSER_BADGE_NODE_NAME]: {
      group: "inline",
      inline: true,
      atom: true,
      attrs: {
        kind: { default: "skill" },
        label: { default: "" },
        text: { default: "" },
        provider: { default: null },
        serverId: { default: null },
        profileIcon: { default: null },
        profileColor: { default: null },
      },
    },
  },
});

const SKILL_BADGE: ComposerBadgeSpec = {
  kind: "skill",
  label: "review",
  text: "/review",
};

const MODEL_BADGE: ComposerBadgeSpec = {
  kind: "model",
  label: "GPT-5.4",
  text: "model:codex/gpt-5.4",
  provider: "codex",
};

const FILE_BADGE: ComposerBadgeSpec = {
  kind: "file",
  label: "input.tsx",
  text: '"src/input.tsx"',
};

function makeDoc(json: unknown): ProseMirrorNode {
  return testSchema.nodeFromJSON(json);
}

describe("composer-editor-doc", () => {
  it("serializes empty, plain, and multi-paragraph docs with empty lines", () => {
    const empty = makeDoc(buildDocJsonFromPlainText(""));
    expect(serializeDocText(empty)).toBe("");
    expect(getDocBadgeRanges(empty)).toEqual([]);

    const multi = makeDoc(buildDocJsonFromPlainText("first\n\nthird\n"));
    expect(serializeDocText(multi)).toBe("first\n\nthird\n");
    expect(pmPosToTextOffset(multi, textOffsetToPmPos(multi, 0))).toBe(0);
    expect(pmPosToTextOffset(multi, textOffsetToPmPos(multi, 5))).toBe(5);
    expect(pmPosToTextOffset(multi, textOffsetToPmPos(multi, 6))).toBe(6);
    expect(pmPosToTextOffset(multi, textOffsetToPmPos(multi, 7))).toBe(7);
    expect(pmPosToTextOffset(multi, textOffsetToPmPos(multi, 12))).toBe(12);
    expect(pmPosToTextOffset(multi, textOffsetToPmPos(multi, 13))).toBe(13);
  });

  it("handles badges at start, middle, end, and adjacent badges", () => {
    const doc = makeDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            buildBadgeNodeJson(SKILL_BADGE),
            buildBadgeNodeJson(MODEL_BADGE),
            { type: "text", text: " on " },
            buildBadgeNodeJson(FILE_BADGE),
          ],
        },
      ],
    });

    const text = serializeDocText(doc);
    expect(text).toBe('/reviewmodel:codex/gpt-5.4 on "src/input.tsx"');
    expect(getDocBadgeRanges(doc)).toEqual([
      { start: 0, end: 7 },
      { start: 7, end: 26 },
      { start: 30, end: 45 },
    ]);

    // Boundary offsets round-trip cleanly.
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 0, "start"))).toBe(0);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 7, "start"))).toBe(7);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 7, "end"))).toBe(7);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 26, "end"))).toBe(26);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 28, "start"))).toBe(28);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 30, "start"))).toBe(30);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 45, "end"))).toBe(45);

    // Offset strictly inside an atomic badge respects start/end bias.
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 3, "start"))).toBe(0);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 3, "end"))).toBe(7);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 12, "start"))).toBe(7);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 12, "end"))).toBe(26);
  });

  it("maps offsets accurately across multiple paragraphs containing badges and blank lines", () => {
    const doc = makeDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Use " }, buildBadgeNodeJson(SKILL_BADGE)],
        },
        { type: "paragraph" },
        {
          type: "paragraph",
          content: [buildBadgeNodeJson(MODEL_BADGE), { type: "text", text: " now" }],
        },
      ],
    });

    const text = serializeDocText(doc);
    // "Use /review" (11) + "\n" (1) + "" (0) + "\n" (1) + "model:codex/gpt-5.4 now" (23)
    expect(text).toBe("Use /review\n\nmodel:codex/gpt-5.4 now");
    expect(getDocBadgeRanges(doc)).toEqual([
      { start: 4, end: 11 },
      { start: 13, end: 32 },
    ]);

    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 11))).toBe(11);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 12))).toBe(12);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 13, "start"))).toBe(13);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 32, "end"))).toBe(32);
    expect(pmPosToTextOffset(doc, textOffsetToPmPos(doc, 36))).toBe(36);
  });

  it("computes minimal diffs for single-slice text replacements", () => {
    expect(computeMinimalTextDiff("same", "same")).toBeNull();
    expect(computeMinimalTextDiff("Use /review on foo", "Use /review on bar")).toEqual({
      start: 15,
      previousEnd: 18,
      insertedText: "bar",
    });
    expect(computeMinimalTextDiff("hello world", "hello brave world")).toEqual({
      start: 6,
      previousEnd: 6,
      insertedText: "brave ",
    });
  });

  it("re-hydrates known badges only on token boundaries", () => {
    const known = new Map<string, ComposerBadgeSpec>([
      [SKILL_BADGE.text, SKILL_BADGE],
      [MODEL_BADGE.text, MODEL_BADGE],
    ]);

    const doc = makeDoc(
      buildDocJsonFromPlainText(
        "Run /review and /review-extra with model:codex/gpt-5.4.\n/review",
        known,
      ),
    );

    expect(serializeDocText(doc)).toBe(
      "Run /review and /review-extra with model:codex/gpt-5.4.\n/review",
    );
    expect(getDocBadgeRanges(doc)).toEqual([
      { start: 4, end: 11 },
      { start: 35, end: 54 },
      { start: 56, end: 63 },
    ]);
  });
});

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("createBadgeMemory", () => {
  it("brings remembered badges back after a reload", () => {
    const storage = memoryStorage();
    createBadgeMemory(storage).remember({
      kind: "agent",
      label: "Ally",
      text: "agent:Ally (abc)",
      provider: "claude",
    });

    const reloaded = createBadgeMemory(storage);
    expect(reloaded.badges.get("agent:Ally (abc)")).toMatchObject({ kind: "agent", label: "Ally" });
  });

  it("ignores corrupt storage and works without storage", () => {
    expect(
      createBadgeMemory(memoryStorage({ "paseo.composer.badges.v1": "{nope" })).badges.size,
    ).toBe(0);
    const memory = createBadgeMemory(null);
    memory.remember({ kind: "skill", label: "review", text: "/review" });
    expect(memory.badges.has("/review")).toBe(true);
  });

  it("hands out a new map for a new badge and leaves the old one as it was", () => {
    const memory = createBadgeMemory(null);
    const before = memory.badges;
    memory.remember({ kind: "skill", label: "review", text: "/review" });
    expect(before.has("/review")).toBe(false);
    expect(memory.badges).not.toBe(before);
    expect(memory.badges.has("/review")).toBe(true);
  });
});

describe("buildDocJsonFromPlainText", () => {
  it("turns [[kind:ref|name]] tags back into badges without any memory", () => {
    const doc = buildDocJsonFromPlainText("ask [[model:claude/opus|Opus]] now");
    expect(doc.content[0]).toEqual({
      type: "paragraph",
      content: [
        { type: "text", text: "ask " },
        buildBadgeNodeJson({
          kind: "model",
          label: "Opus",
          text: "[[model:claude/opus|Opus]]",
          provider: "claude",
        }),
        { type: "text", text: " now" },
      ],
    });
  });
});

describe("buildDocJsonFromPlainText with remembered badges", () => {
  it("restores a remembered tag as its remembered badge", () => {
    const remembered: ComposerBadgeSpec = {
      kind: "agent",
      label: "Ally",
      text: "[[agent:a1|Ally]]",
      provider: "claude",
    };
    const memory = createBadgeMemory(null);
    memory.remember(remembered);
    const doc = buildDocJsonFromPlainText("ask [[agent:a1|Ally]] now", memory.badges);
    expect(doc.content[0]).toEqual({
      type: "paragraph",
      content: [
        { type: "text", text: "ask " },
        buildBadgeNodeJson(remembered),
        { type: "text", text: " now" },
      ],
    });
  });

  it("sees a badge remembered after an earlier restore", () => {
    const memory = createBadgeMemory(null);
    expect(buildDocJsonFromPlainText("see /review", memory.badges).content[0].content).toEqual([
      { type: "text", text: "see /review" },
    ]);
    memory.remember({ kind: "skill", label: "review", text: "/review" });
    expect(buildDocJsonFromPlainText("see /review", memory.badges).content[0].content).toEqual([
      { type: "text", text: "see " },
      buildBadgeNodeJson({ kind: "skill", label: "review", text: "/review" }),
    ]);
  });
});

describe("keyDownEventFromKeyPress", () => {
  function keyPress(nativeEvent: EditorKeyPressEvent["nativeEvent"]) {
    const calls = { preventDefault: 0 };
    const event = {
      nativeEvent,
      preventDefault: () => {
        calls.preventDefault += 1;
      },
    } as EditorKeyPressEvent;
    return { event, calls };
  }

  it("carries the key, modifiers and IME state", () => {
    const { event } = keyPress({
      key: "Enter",
      shiftKey: false,
      metaKey: true,
      ctrlKey: false,
      altKey: true,
      isComposing: true,
      keyCode: 229,
    });
    const { preventDefault: _preventDefault, ...mapped } = keyDownEventFromKeyPress(event);
    expect(mapped).toEqual({
      key: "Enter",
      shiftKey: false,
      metaKey: true,
      ctrlKey: false,
      altKey: true,
      isComposing: true,
      keyCode: 229,
    });
  });

  it("reads missing modifiers as released", () => {
    const { event } = keyPress({ key: "ArrowUp" });
    const mapped = keyDownEventFromKeyPress(event);
    expect([mapped.shiftKey, mapped.metaKey, mapped.ctrlKey, mapped.altKey]).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(mapped.isComposing).toBe(false);
    expect(mapped.keyCode).toBeUndefined();
  });

  it("prevents the original key press", () => {
    const { event, calls } = keyPress({ key: "Enter" });
    keyDownEventFromKeyPress(event).preventDefault();
    expect(calls.preventDefault).toBe(1);
  });
});

describe("image reference badges in composer doc", () => {
  it("hydrates and serializes [[image:id|name]] tags and persists them in badge memory", () => {
    const text = "check here this image [[image:att-42|cleanshot2025-xx.jpg]] ";
    const doc = makeDoc(buildDocJsonFromPlainText(text));
    expect(serializeDocText(doc)).toBe(text);
    expect(getDocBadgeRanges(doc)).toEqual([{ start: 22, end: text.length - 1 }]);

    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    const memory = createBadgeMemory(storage);
    const badge: ComposerBadgeSpec = {
      kind: "image",
      label: "cleanshot2025-xx.jpg",
      text: "[[image:att-42|cleanshot2025-xx.jpg]]",
    };
    memory.remember(badge);

    const reloaded = createBadgeMemory(storage);
    expect(reloaded.badges.get(badge.text)).toEqual(badge);
  });
});
