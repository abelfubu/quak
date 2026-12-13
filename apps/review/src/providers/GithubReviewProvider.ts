import { invoke } from "@tauri-apps/api/core";
import {
  reviewSessionId,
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
  headRef: string;
  baseRef: string;
  url: string;
  files: GithubFile[];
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
      head: { sha: review.headRef, label: review.headRef },
      comments: [],
      capabilities: { approve: false, requestChanges: false, submitComments: false },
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

  async submit(_session: ReviewSession, _submission: ReviewSubmission): Promise<ReviewSubmissionResult> {
    throw new Error("Review submission is not connected yet");
  }
}
