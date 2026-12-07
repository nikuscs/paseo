import type { InlineReviewEditorState, ReviewLineAnchor } from "@/review";
import type { ReviewableDiffTarget } from "@/utils/diff-layout";
import type { DiffCell, DiffDocumentModel, DiffLineRow } from "./types";

/** The first and last line of a comment. Both are the same target for a single line. */
export interface ReviewRange {
  start: ReviewableDiffTarget;
  end: ReviewableDiffTarget;
}

/** The lines of one hunk, in diff order, that a multi-line comment covers. */
export interface ReviewRangeSpan {
  path: string;
  hunkIndex: number;
  startLineIndex: number;
  endLineIndex: number;
  /** Split layout keeps a range that stays on one side inside that side's column. */
  side: "old" | "new" | null;
}

/**
 * A range stays inside the hunk and column it started in: the agent reads it as one
 * contiguous slice of a hunk, and a hunk header or another file would break that slice.
 */
export function reviewRangeForDrag(input: {
  model: DiffDocumentModel;
  anchor: { rowIndex: number; cellIndex: number };
  focusRowIndex: number;
}): ReviewRange | null {
  const { model, anchor } = input;
  const anchorRow = model.rows[anchor.rowIndex];
  const anchorTarget =
    anchorRow?.kind === "line" ? anchorRow.cells[anchor.cellIndex]?.reviewTarget : null;
  if (!anchorRow || !anchorTarget) return null;

  const step = input.focusRowIndex < anchor.rowIndex ? -1 : 1;
  let focusTarget = anchorTarget;
  for (
    let rowIndex = anchor.rowIndex + step;
    step > 0 ? rowIndex <= input.focusRowIndex : rowIndex >= input.focusRowIndex;
    rowIndex += step
  ) {
    const row = model.rows[rowIndex];
    if (!row || row.kind !== "line" || row.fileIndex !== anchorRow.fileIndex) break;
    const leavesHunk = row.cells.some(
      (cell) =>
        cell !== null &&
        (cell.type === "header" || cell.sourceIdentity.hunkIndex !== anchorTarget.hunkIndex),
    );
    if (leavesHunk) break;
    focusTarget = row.cells[anchor.cellIndex]?.reviewTarget ?? focusTarget;
  }
  return step < 0
    ? { start: focusTarget, end: anchorTarget }
    : { start: anchorTarget, end: focusTarget };
}

export function reviewRangeStartAnchor(range: ReviewRange): ReviewLineAnchor | null {
  if (range.start.key === range.end.key) return null;
  return { side: range.start.side, lineNumber: range.start.lineNumber };
}

/** The lines of a multi-line range; a single line has no span. */
export function reviewRangeSpan(range: ReviewRange): ReviewRangeSpan | null {
  return range.start.lineIndex < range.end.lineIndex ? reviewSelectionSpan(range) : null;
}

/** A selection still being made shows its lines even while it covers only one. */
export function reviewSelectionSpan(range: ReviewRange): ReviewRangeSpan | null {
  const { start, end } = range;
  if (
    start.filePath !== end.filePath ||
    start.hunkIndex !== end.hunkIndex ||
    start.lineIndex > end.lineIndex
  ) {
    return null;
  }
  return {
    path: end.filePath,
    hunkIndex: end.hunkIndex,
    startLineIndex: start.lineIndex,
    endLineIndex: end.lineIndex,
    side: start.side === end.side ? end.side : null,
  };
}

/**
 * A comment names its lines by number, which only the laid-out diff can place. Both ends are
 * looked up in the current diff: the editor's target is a snapshot from when it opened, and a
 * diff that changed since has moved its hunk and line indexes.
 */
export function reviewRangeSpanForEditor(
  model: DiffDocumentModel,
  editor: Pick<InlineReviewEditorState, "target" | "rangeStart"> | null,
): ReviewRangeSpan | null {
  if (!editor?.rangeStart) return null;
  const { target, rangeStart } = editor;
  const targets = reviewTargetsOfFile(model, target.filePath);
  const end = targets.find((candidate) => isLineAtAnchor(candidate, target));
  if (!end) return null;
  const start = targets.find(
    (candidate) => candidate.hunkIndex === end.hunkIndex && isLineAtAnchor(candidate, rangeStart),
  );
  const span = start ? reviewRangeSpan({ start, end }) : null;
  return span && { ...span, side: rangeStart.side === target.side ? target.side : null };
}

function reviewTargetsOfFile(model: DiffDocumentModel, path: string): ReviewableDiffTarget[] {
  const file = model.files.find((entry) => entry.path === path);
  if (!file) return [];
  const targets: ReviewableDiffTarget[] = [];
  for (let rowIndex = file.rowStart; rowIndex < file.rowEnd; rowIndex += 1) {
    const row = model.rows[rowIndex];
    if (row?.kind !== "line") continue;
    for (const cell of row.cells) {
      if (cell?.reviewTarget) targets.push(cell.reviewTarget);
    }
  }
  return targets;
}

function isLineAtAnchor(target: ReviewableDiffTarget, anchor: ReviewLineAnchor): boolean {
  return anchor.side === "old"
    ? target.lineType !== "add" && target.oldLineNumber === anchor.lineNumber
    : target.lineType !== "remove" && target.newLineNumber === anchor.lineNumber;
}

export function isCellInReviewRange(input: {
  span: ReviewRangeSpan;
  row: DiffLineRow;
  cell: DiffCell;
  layout: DiffDocumentModel["layout"];
}): boolean {
  const { span, row, cell } = input;
  if (row.path !== span.path || cell.type === "header") return false;
  const { hunkIndex, lineIndex, side } = cell.sourceIdentity;
  if (hunkIndex !== span.hunkIndex) return false;
  if (lineIndex < span.startLineIndex || lineIndex > span.endLineIndex) return false;
  return input.layout !== "split" || span.side === null || side === span.side;
}

export interface ReviewRangeRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Document rectangles over the lines of a span, joined where consecutive lines touch. */
export function reviewRangeRectangles(
  model: DiffDocumentModel,
  span: ReviewRangeSpan,
): ReviewRangeRectangle[] {
  const file = model.files.find((entry) => entry.path === span.path);
  if (!file || file.isCollapsed) return [];
  const rectangles: ReviewRangeRectangle[] = [];
  const lastInColumn = new Map<number, ReviewRangeRectangle>();
  for (let rowIndex = file.rowStart; rowIndex < file.rowEnd; rowIndex += 1) {
    const row = model.rows[rowIndex];
    if (row?.kind !== "line") continue;
    const columnWidth = model.viewportWidth / row.cells.length;
    row.cells.forEach((cell, cellIndex) => {
      if (!cell || !isCellInReviewRange({ span, row, cell, layout: model.layout })) return;
      const x = cellIndex * columnWidth;
      const height = row.height - row.reviewHeight;
      const previous = lastInColumn.get(x);
      if (previous && previous.y + previous.height === row.top) {
        previous.height += height;
        return;
      }
      const rectangle = { x, y: row.top, width: columnWidth, height };
      rectangles.push(rectangle);
      lastInColumn.set(x, rectangle);
    });
  }
  return rectangles;
}

/** The row at a document offset, or the nearest one when the offset is outside every row. */
export function nearestRowIndexAtDocumentOffset(
  rows: DiffDocumentModel["rows"],
  documentY: number,
): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const row = rows[middle];
    if (row && row.top + row.height <= documentY) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, Math.min(rows.length - 1, low));
}
