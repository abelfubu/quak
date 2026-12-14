export type ReviewSource =
  | { kind: "github"; repo: string; pullRequest: number }
  | { kind: "agent"; reviewId: string; origin?: string; title?: string };

export type ReviewFileStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type-changed";

export interface ReviewFile {
  /** New path, or the old path for a deletion. Git-style `/` separators. */
  path: string;
  oldPath?: string;
  status: ReviewFileStatus;
  additions: number;
  deletions: number;
  binary?: boolean;
  /** Optional eager patch; lazy providers load it separately. */
  patch?: string;
  commentCount?: number;
}

export type ReviewSide = "LEFT" | "RIGHT";

export interface ReviewCommentAnchor {
  path: string;
  side: ReviewSide;
  line: number;
  startLine?: number;
  startSide?: ReviewSide;
  /** Local pending anchor could not be mapped safely after a refresh. */
  stale?: boolean;
  staleReason?: string;
}

export interface ReviewComment extends ReviewCommentAnchor {
  id: string;
  parentId?: string;
  body: string;
  state: "draft" | "pending" | "submitted" | "outdated";
  author?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ReviewThread {
  id: string;
  parentId?: string;
  comments: ReviewComment[];
  resolved?: boolean;
  outdated?: boolean;
}

export interface ReviewRevision {
  sha: string;
  label: string;
}

export interface ReviewCapabilities {
  approve: boolean;
  requestChanges: boolean;
  submitComments: boolean;
}

export interface ReviewSession {
  /** Stable per PR or agent handoff. A new head SHA does not create another tab. */
  id: string;
  title: string;
  source: ReviewSource;
  base: ReviewRevision;
  head: ReviewRevision;
  files: ReviewFile[];
  /** GitHub conversations; absent for flat local/agent comments. */
  threads?: ReviewThread[];
  comments: ReviewComment[];
  /** Authenticated provider user, when available. Used to enable mutations on own comments. */
  viewer?: string;
  capabilities: ReviewCapabilities;
}

export interface ReviewFileDiff {
  file: ReviewFile;
  oldText: string | null;
  newText: string | null;
  truncated?: boolean;
  /** Unified patch supplied by providers such as GitHub. */
  patch?: string;
}

export type ReviewEvent = "comment" | "approve" | "request-changes";

export interface ReviewSubmission {
  body: string;
  event: ReviewEvent;
  comments: ReviewComment[];
}

export interface ReviewSubmissionResult {
  id: string;
  url?: string;
}

/** Transport boundary. UI and tab management do not know GitHub or Rex. */
export interface ReviewProvider {
  load(request: ReviewSource): Promise<ReviewSession>;
  refresh(session: ReviewSession): Promise<ReviewSession>;
  loadFileDiff(session: ReviewSession, file: ReviewFile): Promise<ReviewFileDiff>;
  submit(session: ReviewSession, submission: ReviewSubmission): Promise<ReviewSubmissionResult>;
  updateComment?(session: ReviewSession, commentId: string, body: string): Promise<void>;
  deleteComment?(session: ReviewSession, commentId: string): Promise<void>;
  replyToThread?(session: ReviewSession, threadId: string, body: string): Promise<ReviewThread>;
}

export function reviewSessionId(source: ReviewSource): string {
  return source.kind === "github"
    ? `github:${source.repo}#${source.pullRequest}`
    : `agent:${source.reviewId}`;
}
