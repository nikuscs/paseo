import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import { describe, expect, it } from "vitest";
import { buildDiffDocumentModel } from "./model";
import {
  isCellInReviewRange,
  nearestRowIndexAtDocumentOffset,
  reviewRangeForDrag,
  reviewRangeRectangles,
  reviewRangeSpan,
  reviewSelectionSpan,
  reviewRangeSpanForEditor,
  reviewRangeStartAnchor,
  type ReviewRangeSpan,
} from "./review-range";
import type { DiffDocumentModel, DiffLineRow } from "./types";

// Rows per layout, with `h` a hunk header:
//   unified  0:h  1:ctx 10/20  2:-11  3:-12  4:+21  5:+22  6:ctx 13/23  7:h  8:ctx 40/50  9:+51
//   split    0:h  1:10|20      2:11|21  3:12|22  4:13|23  5:h  6:40|50  7:·|51
function file(path = "src/a.ts"): ParsedDiffFile {
  return {
    path,
    isNew: false,
    isDeleted: false,
    additions: 3,
    deletions: 2,
    hunks: [
      {
        oldStart: 10,
        oldCount: 4,
        newStart: 20,
        newCount: 4,
        lines: [
          { type: "header", content: "@@ -10,4 +20,4 @@" },
          { type: "context", content: "before" },
          { type: "remove", content: "old one" },
          { type: "remove", content: "old two" },
          { type: "add", content: "new one" },
          { type: "add", content: "new two" },
          { type: "context", content: "after" },
        ],
      },
      {
        oldStart: 40,
        oldCount: 1,
        newStart: 50,
        newCount: 2,
        lines: [
          { type: "header", content: "@@ -40,1 +50,2 @@" },
          { type: "context", content: "next hunk" },
          { type: "add", content: "next add" },
        ],
      },
    ],
  };
}

function buildModel(layout: "unified" | "split", files = [file()]): DiffDocumentModel {
  return buildDiffDocumentModel({
    files,
    collapsedFilePaths: new Set(),
    layout,
    wrapLines: false,
    viewportWidth: 400,
    typography: { family: "monospace", size: 12, lineHeight: 18 },
    measureText: { measure: (text: string) => Array.from(text).length * 10 },
    palette: {
      surface: "#000",
      headerSurface: "#111",
      border: "#222",
      foreground: "#fff",
      foregroundMuted: "#aaa",
      addition: "green",
      deletion: "red",
      additionBackground: "#010",
      deletionBackground: "#100",
      emptyBackground: "#111",
      selection: "blue",
      headerActiveSurface: "#222",
      headerBorder: "#333",
      statusSuccess: "green",
      statusDanger: "red",
      statusWarning: "orange",
      syntax: {},
    },
    labels: { binary: "Binary", tooLarge: "Too large" },
  });
}

function drag(
  model: DiffDocumentModel,
  anchorRowIndex: number,
  focusRowIndex: number,
  cellIndex = 0,
): string | null {
  const range = reviewRangeForDrag({
    model,
    anchor: { rowIndex: anchorRowIndex, cellIndex },
    focusRowIndex,
  });
  return range && `${range.start.key} → ${range.end.key}`;
}

function highlighted(model: DiffDocumentModel, span: ReviewRangeSpan): string[] {
  return model.rows
    .filter((row): row is DiffLineRow => row.kind === "line")
    .flatMap((row) =>
      row.cells.flatMap((cell) =>
        cell && isCellInReviewRange({ span, row, cell, layout: model.layout })
          ? [`${cell.sourceIdentity.side}:${cell.lineNumber}`]
          : [],
      ),
    );
}

describe("review range drag", () => {
  it("orders the range in diff order whichever way the pointer moved", () => {
    const model = buildModel("unified");
    expect(drag(model, 1, 5)).toBe("src/a.ts:new:20 → src/a.ts:new:22");
    expect(drag(model, 5, 1)).toBe("src/a.ts:new:20 → src/a.ts:new:22");
    expect(drag(model, 4, 4)).toBe("src/a.ts:new:21 → src/a.ts:new:21");
  });

  it("lets a unified range start on a removed line and end on an added one", () => {
    expect(drag(buildModel("unified"), 2, 4)).toBe("src/a.ts:old:11 → src/a.ts:new:21");
  });

  it("stops at the hunk the drag started in", () => {
    const model = buildModel("unified");
    expect(drag(model, 5, 9)).toBe("src/a.ts:new:22 → src/a.ts:new:23");
    expect(drag(model, 4, 0)).toBe("src/a.ts:new:20 → src/a.ts:new:21");
    expect(drag(model, 8, 2)).toBe("src/a.ts:new:50 → src/a.ts:new:50");
  });

  it("stops at the file the drag started in", () => {
    const model = buildModel("unified", [file("src/a.ts"), file("src/b.ts")]);
    const lastRowOfFirstFile = model.files[0]!.rowEnd - 1;
    expect(drag(model, lastRowOfFirstFile, model.rows.length - 1)).toBe(
      "src/a.ts:new:51 → src/a.ts:new:51",
    );
  });

  it("keeps a split range in the column it started in", () => {
    const model = buildModel("split");
    expect(drag(model, 1, 3, 1)).toBe("src/a.ts:new:20 → src/a.ts:new:22");
    expect(drag(model, 2, 4, 0)).toBe("src/a.ts:old:11 → src/a.ts:old:13");
    // The old column has no line beside the last addition, so the range ends on the line above.
    expect(drag(model, 6, 7, 0)).toBe("src/a.ts:old:40 → src/a.ts:old:40");
  });

  it("has no range to offer from a hunk header", () => {
    expect(drag(buildModel("unified"), 0, 3)).toBeNull();
  });

  it("names the first line only when the range covers more than one", () => {
    const model = buildModel("unified");
    const range = (focusRowIndex: number) =>
      reviewRangeForDrag({ model, anchor: { rowIndex: 2, cellIndex: 0 }, focusRowIndex })!;
    expect(reviewRangeStartAnchor(range(4))).toEqual({ side: "old", lineNumber: 11 });
    expect(reviewRangeStartAnchor(range(2))).toBeNull();
    expect(reviewRangeSpan(range(2))).toBeNull();
  });
});

describe("review range highlight", () => {
  it("covers every unified row between the first and last line", () => {
    const model = buildModel("unified");
    const range = reviewRangeForDrag({
      model,
      anchor: { rowIndex: 1, cellIndex: 0 },
      focusRowIndex: 4,
    })!;
    expect(highlighted(model, reviewRangeSpan(range)!)).toEqual([
      "new:20",
      "old:11",
      "old:12",
      "new:21",
    ]);
  });

  it("stays in one split column for a range on one side", () => {
    const model = buildModel("split");
    const range = reviewRangeForDrag({
      model,
      anchor: { rowIndex: 1, cellIndex: 1 },
      focusRowIndex: 3,
    })!;
    expect(highlighted(model, reviewRangeSpan(range)!)).toEqual(["new:20", "new:21", "new:22"]);
  });

  it("places a saved range from its line numbers in either layout", () => {
    const unified = buildModel("unified");
    const range = reviewRangeForDrag({
      model: unified,
      anchor: { rowIndex: 2, cellIndex: 0 },
      focusRowIndex: 5,
    })!;
    const editor = { target: range.end, rangeStart: reviewRangeStartAnchor(range) };

    expect(highlighted(unified, reviewRangeSpanForEditor(unified, editor)!)).toEqual([
      "old:11",
      "old:12",
      "new:21",
      "new:22",
    ]);
    const split = buildModel("split");
    expect(highlighted(split, reviewRangeSpanForEditor(split, editor)!)).toEqual([
      "old:11",
      "new:21",
      "old:12",
      "new:22",
    ]);
  });

  it("finds an old-side context line that unified layout shows on the new side", () => {
    const split = buildModel("split");
    const range = reviewRangeForDrag({
      model: split,
      anchor: { rowIndex: 1, cellIndex: 0 },
      focusRowIndex: 3,
    })!;
    const editor = { target: range.end, rangeStart: reviewRangeStartAnchor(range) };
    expect(editor.rangeStart).toEqual({ side: "old", lineNumber: 10 });

    const unified = buildModel("unified");
    expect(highlighted(unified, reviewRangeSpanForEditor(unified, editor)!)).toEqual([
      "new:20",
      "old:11",
      "old:12",
    ]);
  });

  it("follows the comment when the diff changes under an open editor", () => {
    const before = buildModel("unified");
    const range = reviewRangeForDrag({
      model: before,
      anchor: { rowIndex: 4, cellIndex: 0 },
      focusRowIndex: 6,
    })!;
    const editor = { target: range.end, rangeStart: reviewRangeStartAnchor(range) };
    expect(editor).toMatchObject({
      target: { hunkIndex: 0, lineIndex: 6, lineNumber: 23 },
      rangeStart: { side: "new", lineNumber: 21 },
    });

    // A new hunk above, and two more removed lines inside the hunk: both indexes move.
    const changed = file();
    const hunk = changed.hunks[0]!;
    const after = buildModel("unified", [
      {
        ...changed,
        hunks: [
          {
            oldStart: 1,
            oldCount: 1,
            newStart: 1,
            newCount: 2,
            lines: [
              { type: "header", content: "@@ -1,1 +1,2 @@" },
              { type: "context", content: "top" },
              { type: "add", content: "inserted" },
            ],
          },
          {
            ...hunk,
            lines: [
              hunk.lines[0]!,
              { type: "remove", content: "gone one" },
              { type: "remove", content: "gone two" },
              ...hunk.lines.slice(1),
            ],
          },
          changed.hunks[1]!,
        ],
      },
    ]);

    expect(highlighted(after, reviewRangeSpanForEditor(after, editor)!)).toEqual([
      "new:21",
      "new:22",
      "new:23",
    ]);
  });

  it("has nothing to highlight for a single line or a start the diff no longer has", () => {
    const model = buildModel("unified");
    const target = (model.rows[4] as DiffLineRow).cells[0]!.reviewTarget!;
    expect(reviewRangeSpanForEditor(model, { target, rangeStart: null })).toBeNull();
    expect(
      reviewRangeSpanForEditor(model, { target, rangeStart: { side: "new", lineNumber: 99 } }),
    ).toBeNull();
    expect(reviewRangeSpanForEditor(model, null)).toBeNull();
  });
});

describe("review range rectangles", () => {
  const rangeOf = (
    model: DiffDocumentModel,
    anchorRowIndex: number,
    focusRowIndex: number,
    cellIndex = 0,
  ) =>
    reviewRangeForDrag({ model, anchor: { rowIndex: anchorRowIndex, cellIndex }, focusRowIndex })!;

  it("joins consecutive lines into one rectangle", () => {
    const model = buildModel("unified");
    const first = model.rows[1]!;
    expect(reviewRangeRectangles(model, reviewRangeSpan(rangeOf(model, 1, 4))!)).toEqual([
      { x: 0, y: first.top, width: 400, height: model.lineHeight * 4 },
    ]);
  });

  it("covers the one line a selection starts on", () => {
    const model = buildModel("unified");
    const range = rangeOf(model, 4, 4);
    expect(reviewRangeSpan(range)).toBeNull();
    expect(reviewRangeRectangles(model, reviewSelectionSpan(range)!)).toEqual([
      { x: 0, y: model.rows[4]!.top, width: 400, height: model.lineHeight },
    ]);
  });

  it("stays in the split column the range lives in", () => {
    const model = buildModel("split");
    expect(reviewRangeRectangles(model, reviewRangeSpan(rangeOf(model, 1, 3, 1))!)).toEqual([
      { x: 200, y: model.rows[1]!.top, width: 200, height: model.lineHeight * 3 },
    ]);
  });

  it("has nothing to cover in a collapsed file", () => {
    const expanded = buildModel("unified");
    const span = reviewRangeSpan(rangeOf(expanded, 1, 4))!;
    const collapsed = { ...expanded, files: [{ ...expanded.files[0]!, isCollapsed: true }] };
    expect(reviewRangeRectangles(collapsed, span)).toEqual([]);
  });
});

describe("nearest row at a document offset", () => {
  it("clamps offsets above and below the document to its first and last rows", () => {
    const model = buildModel("unified");
    const third = model.rows[2]!;
    expect(nearestRowIndexAtDocumentOffset(model.rows, third.top + 1)).toBe(2);
    expect(nearestRowIndexAtDocumentOffset(model.rows, -50)).toBe(0);
    expect(nearestRowIndexAtDocumentOffset(model.rows, model.height + 500)).toBe(
      model.rows.length - 1,
    );
  });
});
