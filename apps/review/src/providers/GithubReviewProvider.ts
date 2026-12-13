import { invoke } from "@tauri-apps/api/core";
import {
  normalizeCommentAnchor,
  reviewSessionId,
  type ReviewComment,
  type ReviewFile,
  type ReviewFileDiff,
  type ReviewProvider,
  type ReviewSession,
  type ReviewSource,
  type ReviewSubmission,
  type ReviewSubmissionResult,
} from "@quak/review-core";

interface GithubFile {
  path: string;
  status: ReviewFile["status"];
  oldPath?: string | null;
  additions: number;
  deletions: number;
  patch?: string | null;
}

interface GithubReview {
  repo: string;
  number: number;
  title: string;
  body: string;
  author: string;
  viewer: string;
  headRef: string;
  headSha?: string;
  baseRef: string;
  url: string;
  files: GithubFile[];
  comments?: GithubExistingComment[];
}

interface GithubExistingComment {
  id: string;
  path: string;
  body: string;
  side: "LEFT" | "RIGHT";
  line: number;
  startLine?: number | null;
  startSide?: "LEFT" | "RIGHT" | null;
  state: ReviewComment["state"];
  author?: string | null;
  createdAt?: string | null;
}

export class GithubReviewProvider implements ReviewProvider {
  private patches = new Map<string, string>();

  async load(source: ReviewSource): Promise<ReviewSession> {
    if (source.kind !== "github") throw new Error("This provider only opens GitHub pull requests");
    const review = await invoke<GithubReview>("load_github_review", {
      repo: source.repo,
      number: source.pullRequest,
    });
    const id = reviewSessionId(source);
    for (const file of review.files) {
      if (file.patch) this.patches.set(`${id}:${file.path}`, file.patch);
    }
    return {
      id,
      title: review.title,
      source,
      base: { sha: review.baseRef, label: review.baseRef },
      head: { sha: review.headSha ?? review.headRef, label: review.headRef },
      comments: (review.comments ?? []).map((comment) => ({
        ...comment,
        startLine: comment.startLine ?? undefined,
        startSide: comment.startSide ?? undefined,
        author: comment.author ?? undefined,
        createdAt: comment.createdAt ?? undefined,
      })),
      viewer: review.viewer,
      capabilities: { approve: true, requestChanges: true, submitComments: true },
      files: review.files.map((file) => ({
        path: file.path,
        oldPath: file.oldPath ?? undefined,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        binary: file.patch == null,
        commentCount: 0,
      })),
    };
  }

  refresh(session: ReviewSession) {
    return this.load(session.source);
  }

  async loadFileDiff(session: ReviewSession, file: ReviewFile): Promise<ReviewFileDiff> {
    return { file, oldText: null, newText: null, patch: this.patches.get(`${session.id}:${file.path}`) ?? undefined };
  }

  async submit(session: ReviewSession, submission: ReviewSubmission): Promise<ReviewSubmissionResult> {
    if (session.source.kind !== "github") throw new Error("This provider only submits GitHub reviews");
    const comments = submission.comments.filter((comment) => comment.state === "pending").map((comment) => ({
      ...normalizeCommentAnchor(comment),
      body: comment.body,
    }));
    return invoke<ReviewSubmissionResult>("submit_github_review", {
      repo: session.source.repo,
      number: session.source.pullRequest,
      submission: {
        body: submission.body,
        event: submission.event,
        commitId: session.head.sha,
        comments,
      },
    });
  }

  async updateComment(session: ReviewSession, commentId: string, body: string): Promise<void> {
    if (session.source.kind !== "github") throw new Error("This provider only updates GitHub comments");
    const id = Number(commentId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid GitHub comment ID");
    await invoke("update_github_comment", { repo: session.source.repo, commentId: id, body });
  }

  async deleteComment(session: ReviewSession, commentId: string): Promise<void> {
    if (session.source.kind !== "github") throw new Error("This provider only deletes GitHub comments");
    const id = Number(commentId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid GitHub comment ID");
    await invoke("delete_github_comment", { repo: session.source.repo, commentId: id });
  }
}
