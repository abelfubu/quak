import type { ReviewCommentAnchor, ReviewSide } from "./types";

/** Return a stable top-to-bottom anchor. Single lines omit optional range fields. */
export function normalizeCommentAnchor(anchor: ReviewCommentAnchor): ReviewCommentAnchor {
  const first = anchor.startLine ?? anchor.line;
  const startLine = Math.min(first, anchor.line);
  const line = Math.max(first, anchor.line);
  return {
    path: anchor.path,
    side: anchor.side,
    line,
    startLine: startLine === line ? undefined : startLine,
    startSide: startLine === line ? undefined : anchor.startSide ?? anchor.side,
  };
}

/** Test a line against a single-line or multi-line anchor on one diff side. */
export function commentAnchorIncludes(
  anchor: ReviewCommentAnchor,
  path: string,
  side: ReviewSide,
  line: number,
): boolean {
  if (anchor.path !== path || anchor.side !== side || (anchor.startSide ?? anchor.side) !== side) return false;
  const normalized = normalizeCommentAnchor(anchor);
  return line >= (normalized.startLine ?? normalized.line) && line <= normalized.line;
}
