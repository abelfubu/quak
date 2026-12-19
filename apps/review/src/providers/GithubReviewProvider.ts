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
  type ReviewThread,
} from "@quak/review-core";

interface GithubFile {
  path: string;
  status: ReviewFile["status"];
  oldPath?: string | null;
  additions: number;
  deletions: number;
  patch?: string | null;
}

interface GithubFilePage {
  files: GithubFile[];
  nextCursor?: string | null;
  hasNextPage: boolean;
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
  threads?: GithubThread[];
  files: GithubFile[];
  comments?: GithubExistingComment[];
}

interface GithubExistingComment {
  id: string;
  parentId?: string;
  path: string;
  body: string;
  side: "LEFT" | "RIGHT";
  line: number;
  startLine?: number | null;
  startSide?: "LEFT" | "RIGHT" | null;
  state: ReviewComment["state"];
  author?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

interface GithubThread {
  id: string;
  parentId?: string;
  comments: NonNullable<GithubReview["comments"]>;
  resolved?: boolean;
  outdated?: boolean;
}

function normalizeThread(thread: GithubThread): ReviewThread {
  return {
    ...thread,
    comments: thread.comments.map((comment) => ({
      ...comment,
      startLine: comment.startLine ?? undefined,
      startSide: comment.startSide ?? undefined,
      author: comment.author ?? undefined,
      createdAt: comment.createdAt ?? undefined,
      updatedAt: comment.updatedAt ?? undefined,
    })),
  };
}

export class GithubReviewProvider implements ReviewProvider {
  private patches = new Map<string, string | null>();
  private fileDetails = new Map<string, GithubFile>();
  private patchCursors = new Map<string, string | null>();
  private patchLoads = new Map<string, Promise<void>>();
  private generations = new Map<string, number>();

  async load(source: ReviewSource): Promise<ReviewSession> {
    if (source.kind !== "github") throw new Error("This provider only opens GitHub pull requests");
    const review = await invoke<GithubReview>("load_github_review", {
      repo: source.repo,
      number: source.pullRequest,
    });
    const id = reviewSessionId(source);
    const generation = (this.generations.get(id) ?? 0) + 1;
    this.generations.set(id, generation);
    this.patches = new Map([...this.patches].filter(([key]) => !key.startsWith(`${id}:`)));
    this.fileDetails = new Map([...this.fileDetails].filter(([key]) => !key.startsWith(`${id}:`)));
    this.patchCursors.delete(id);
    this.patchLoads.delete(id);
    for (const file of review.files) {
      if (this.generations.get(id) === generation && file.patch) this.patches.set(`${id}:${file.path}`, file.patch);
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
        updatedAt: comment.updatedAt ?? undefined,
      })),
      threads: (review.threads ?? []).map(normalizeThread),
      viewer: review.viewer,
      capabilities: { approve: true, requestChanges: true, submitComments: true },
      files: review.files.map((file) => ({
        path: file.path,
        oldPath: file.oldPath ?? undefined,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        binary: file.patch === null,
        commentCount: 0,
      })),
    };
  }

  refresh(session: ReviewSession) {
    return this.load(session.source);
  }

  private async scanPatchPages(session: ReviewSession, file: ReviewFile): Promise<void> {
    if (session.source.kind !== "github") return;
    const target = `${session.id}:${file.path}`;
    const generation = this.generations.get(session.id) ?? 0;
    let cursor = this.patchCursors.get(session.id) ?? null;
    while (!this.patches.has(target)) {
      if (this.generations.get(session.id) !== generation) return;
      const page = await invoke<GithubFilePage>("load_github_patch_page", {
        repo: session.source.repo,
        number: session.source.pullRequest,
        cursor,
      });
      if (this.generations.get(session.id) !== generation) return;
      for (const item of page.files) {
        this.patches.set(`${session.id}:${item.path}`, item.patch ?? null);
        this.fileDetails.set(`${session.id}:${item.path}`, item);
      }
      if (page.nextCursor) this.patchCursors.set(session.id, page.nextCursor);
      if (this.patches.has(target)) return;
      if (!page.hasNextPage) throw new Error(`GitHub did not return a patch for ${file.path}`);
      cursor = page.nextCursor ?? null;
      if (!cursor) throw new Error("GitHub omitted the next patch-page cursor");
      this.patchCursors.set(session.id, cursor);
    }
  }

  private async loadPatch(session: ReviewSession, file: ReviewFile): Promise<void> {
    const key = `${session.id}:${file.path}`;
    if (this.patches.has(key)) return;
    const existing = this.patchLoads.get(session.id);
    if (existing) {
      await existing;
      return this.loadPatch(session, file);
    }
    const request = this.scanPatchPages(session, file);
    this.patchLoads.set(session.id, request);
    try {
      await request;
    } finally {
      if (this.patchLoads.get(session.id) === request) this.patchLoads.delete(session.id);
    }
  }

  async loadFileDiff(session: ReviewSession, file: ReviewFile): Promise<ReviewFileDiff> {
    const key = `${session.id}:${file.path}`;
    await this.loadPatch(session, file);
    const patch = this.patches.get(key) ?? undefined;
    const detail = this.fileDetails.get(key);
    return {
      file: { ...file, oldPath: detail?.oldPath ?? file.oldPath, binary: patch == null },
      oldText: null,
      newText: null,
      patch,
    };
  }

  async submit(session: ReviewSession, submission: ReviewSubmission): Promise<ReviewSubmissionResult> {
    if (session.source.kind !== "github") throw new Error("This provider only submits GitHub reviews");
    if (!session.head.sha) throw new Error("The PR head commit SHA is missing");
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

  async replyToThread(session: ReviewSession, threadId: string, body: string): Promise<ReviewThread> {
    if (session.source.kind !== "github") throw new Error("Replies are supported only for GitHub reviews");
    const thread = await invoke<GithubThread>("reply_github_thread", {
      repo: session.source.repo,
      number: session.source.pullRequest,
      threadId,
      body,
    });
    return normalizeThread(thread);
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
