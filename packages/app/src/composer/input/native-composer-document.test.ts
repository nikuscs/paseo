import { describe, expect, it } from "vitest";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import {
  badgeTextRanges,
  displayToTextOffset,
  replaceTextRange,
  segmentsFromHtml,
  segmentsFromPlainText,
  segmentsLayoutText,
  segmentsToHtml,
  serializeSegments,
  textToDisplayOffset,
  type NativeBadgeImage,
  type NativeComposerSegment,
} from "./native-composer-document";

const SKILL: ComposerBadgeSpec = { kind: "skill", label: "review", text: "/review" };
const MODEL: ComposerBadgeSpec = {
  kind: "model",
  label: "Opus",
  text: "[[model:claude/opus|Opus]]",
  provider: "claude",
};

function snapshots() {
  const byUri = new Map<string, ComposerBadgeSpec>();
  return {
    image: (spec: ComposerBadgeSpec): NativeBadgeImage => {
      const uri = `file:///cache/badge-${byUri.size + 1}.png`;
      byUri.set(uri, spec);
      return { uri, width: 52, height: 19 };
    },
    badge: (uri: string) => byUri.get(uri),
  };
}

describe("native composer document", () => {
  it("turns tags in plain text into badges and back", () => {
    const segments = segmentsFromPlainText("Ask [[model:claude/opus|Opus]] now\nok");
    expect(segments).toEqual([
      { type: "text", text: "Ask " },
      {
        type: "badge",
        spec: { kind: "model", label: "Opus", text: MODEL.text, provider: "claude" },
      },
      { type: "text", text: " now\nok" },
    ]);
    expect(serializeSegments(segments)).toBe("Ask [[model:claude/opus|Opus]] now\nok");
  });

  it("restores remembered command badges from plain text", () => {
    const segments = segmentsFromPlainText("/review this", new Map([[SKILL.text, SKILL]]));
    expect(segments[0]).toEqual({ type: "badge", spec: SKILL });
  });

  it("round-trips through the editor HTML", () => {
    const images = snapshots();
    const segments: NativeComposerSegment[] = [
      { type: "text", text: "a < b & " },
      { type: "badge", spec: MODEL },
      { type: "text", text: "\n\nlast" },
    ];
    const html = segmentsToHtml(segments, images.image);
    expect(html).toBe(
      '<html>\n<p>a &lt; b &amp; <img src="file:///cache/badge-1.png" width="52" height="19"/></p>\n<br>\n<p>last</p>\n</html>',
    );
    expect(segmentsFromHtml(html, images.badge)).toEqual(segments);
  });

  it("parses the shapes native editors emit", () => {
    const images = snapshots();
    const { uri } = images.image(MODEL);
    expect(serializeSegments(segmentsFromHtml("<html>\n<p></p>\n</html>", images.badge))).toBe("");
    expect(
      serializeSegments(
        segmentsFromHtml(
          `<html>\n<p>hi <img src="${uri}" width="52" height="19" />&nbsp;x</p>\n<p>a<br>b</p>\n</html>`,
          images.badge,
        ),
      ),
    ).toBe(`hi ${MODEL.text} x\na\nb`);
  });

  it("drops images that are not badge snapshots", () => {
    const segments = segmentsFromHtml(
      '<html><p>see <img src="file:///photo.png" width="10" height="10"/>here</p></html>',
      () => undefined,
    );
    expect(segments).toEqual([{ type: "text", text: "see here" }]);
  });

  it("maps offsets across badges in both directions", () => {
    const segments: NativeComposerSegment[] = [
      { type: "text", text: "Hi " },
      { type: "badge", spec: MODEL },
      { type: "text", text: " go" },
    ];
    const badgeEnd = 3 + MODEL.text.length;
    expect(displayToTextOffset(segments, 3)).toBe(3);
    expect(displayToTextOffset(segments, 4)).toBe(badgeEnd);
    expect(displayToTextOffset(segments, 6)).toBe(badgeEnd + 2);
    expect(textToDisplayOffset(segments, 3)).toBe(3);
    expect(textToDisplayOffset(segments, 5)).toBe(4);
    expect(textToDisplayOffset(segments, badgeEnd + 3)).toBe(7);
    expect(badgeTextRanges(segments)).toEqual([{ start: 3, end: badgeEnd }]);
  });

  it("replaces a typed trigger with a badge and puts the caret after it", () => {
    const segments: NativeComposerSegment[] = [{ type: "text", text: "use #op please" }];
    const result = replaceTextRange(segments, { start: 4, end: 7 }, [
      { type: "badge", spec: MODEL },
      { type: "text", text: " " },
    ]);
    expect(serializeSegments(result.segments)).toBe(`use ${MODEL.text}  please`);
    expect(result.caret).toBe(4 + MODEL.text.length + 1);
  });

  it("replaces a badge the range touches as a whole", () => {
    const segments: NativeComposerSegment[] = [
      { type: "badge", spec: SKILL },
      { type: "text", text: " x" },
    ];
    const result = replaceTextRange(segments, { start: 2, end: 3 }, []);
    expect(result.segments).toEqual([{ type: "text", text: " x" }]);
  });

  it("keeps a trailing empty line and ignores empty text runs", () => {
    expect(
      serializeSegments(segmentsFromHtml("<html>\n<p>a</p>\n<br>\n</html>", () => undefined)),
    ).toBe("a\n");
    expect(
      serializeSegments(segmentsFromHtml("<html><p>a</p><p></p><p>b</p></html>", () => undefined)),
    ).toBe("a\n\nb");
  });

  it("measures badges by their label", () => {
    const segments: NativeComposerSegment[] = [
      { type: "text", text: "ask " },
      { type: "badge", spec: MODEL },
    ];
    expect(segmentsLayoutText(segments)).toBe("ask \u2003Opus\u2002");
  });
});
