import type { ReviewComment } from "./types";

export interface ReviewCommentReply {
  comment: ReviewComment;
  children: ReviewCommentReply[];
}

/** Build nested replies without hiding comments whose parent was deleted or omitted. */
export function buildCommentReplyTree(comments: readonly ReviewComment[]): ReviewCommentReply[] {
  const nodes = new Map(comments.map((comment) => [comment.id, { comment, children: [] as ReviewCommentReply[] }]));
  const roots: ReviewCommentReply[] = [];
  for (const node of nodes.values()) {
    const parent = node.comment.parentId ? nodes.get(node.comment.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

export function threadCommentCount(thread: { comments: ReviewComment[] }): number {
  return thread.comments.length;
}
