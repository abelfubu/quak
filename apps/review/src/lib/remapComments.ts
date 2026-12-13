import type { ReviewComment, ReviewCommentAnchor, ReviewFile } from "@quak/review-core";
import { parseDiff, type DiffCell } from "./diff";

function cellFor(anchor: ReviewCommentAnchor, file?: ReviewFile): DiffCell | undefined {
  if (!file?.patch) return undefined;
  const row = parseDiff(file.patch, "split", false).find((item) => (anchor.side === "LEFT" ? item.left : item.right)?.line === anchor.line);
  return anchor.side === "LEFT" ? row?.left : row?.right;
}

function sameCell(left: DiffCell | undefined, right: DiffCell | undefined): boolean {
  return !!left && !!right && left.kind === right.kind && left.text === right.text;
}

function mapAnchor(anchor: ReviewCommentAnchor, oldFiles: ReviewFile[], newFiles: ReviewFile[]): ReviewCommentAnchor {
  const oldFile = oldFiles.find((file) => file.path === anchor.path);
  const newFile = newFiles.find((file) => file.path === anchor.path) ?? newFiles.find((file) => file.oldPath === anchor.path);
  if (!newFile?.patch) return { ...anchor, stale: true, staleReason: "The file or its updated diff is unavailable" };

  const oldCell = cellFor(anchor, oldFile);
  const newCell = cellFor(anchor, newFile);
  if (oldCell ? sameCell(oldCell, newCell) : !oldFile?.patch && newCell) {
    return { ...anchor, path: newFile.path, stale: undefined, staleReason: undefined };
  }
  if (!oldCell) return { ...anchor, stale: true, staleReason: "The original line could not be verified after the update" };

  const candidates = parseDiff(newFile.patch, "split", false).flatMap((row) => {
    const cell = anchor.side === "LEFT" ? row.left : row.right;
    return cell && sameCell(oldCell, cell) ? [cell] : [];
  });
  if (candidates.length !== 1) {
    return { ...anchor, stale: true, staleReason: candidates.length ? "The updated line is ambiguous" : "The original line is not in the updated diff" };
  }
  const mapped = { ...anchor, path: newFile.path, line: candidates[0].line, stale: undefined, staleReason: undefined };
  if (anchor.startLine !== undefined && anchor.startSide) {
    const start = mapAnchor({ path: anchor.path, side: anchor.startSide, line: anchor.startLine }, oldFiles, newFiles);
    if (start.stale || start.path !== mapped.path || start.side !== mapped.side) {
      return { ...anchor, stale: true, staleReason: "The updated comment range is ambiguous" };
    }
    mapped.startLine = start.line;
    mapped.startSide = start.side;
  }
  return mapped;
}

/** Remap one local anchor without changing its side or guessing ambiguous lines. */
export function remapReviewAnchor(anchor: ReviewCommentAnchor, oldFiles: ReviewFile[], newFiles: ReviewFile[]): ReviewCommentAnchor {
  return mapAnchor(anchor, oldFiles, newFiles);
}

/** Remap only local pending comments. Submitted/outdated state belongs to GitHub. */
export function remapPendingComments(comments: ReviewComment[], oldFiles: ReviewFile[], newFiles: ReviewFile[]): ReviewComment[] {
  return comments.map((comment) => {
    if (comment.state !== "pending") return comment;
    const mapped = mapAnchor(comment, oldFiles, newFiles);
    return { ...comment, ...mapped };
  });
}
