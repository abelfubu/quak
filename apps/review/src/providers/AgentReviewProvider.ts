import { invoke } from "@tauri-apps/api/core";
import {
  normalizeCommentAnchor,
  type ReviewProvider,
  type ReviewSession,
  type ReviewSource,
  type ReviewSubmission,
  type ReviewSubmissionResult,
} from "@quak/review-core";

interface AgentReviewArtifact extends ReviewSession {
  patches?: Record<string, string>;
}

interface AgentFeedbackResult {
  id: string;
  path: string;
}

export class AgentReviewProvider implements ReviewProvider {
  private patches = new Map<string, string>();

  async load(source: ReviewSource): Promise<ReviewSession> {
    if (source.kind !== "agent") throw new Error("This provider only opens agent reviews");
    const artifact = await invoke<AgentReviewArtifact>("load_agent_review", { reviewId: source.reviewId });
    if (artifact.id !== `agent:${source.reviewId}` || artifact.source.kind !== "agent" || artifact.source.reviewId !== source.reviewId) {
      throw new Error("Agent review ID does not match the requested handoff");
    }
    if (!Array.isArray(artifact.files)) throw new Error("Agent review files must be an array");
    for (const [path, patch] of Object.entries(artifact.patches ?? {})) {
      if (typeof patch === "string") this.patches.set(`${artifact.id}:${path}`, patch);
    }
    const { patches: _patches, ...session } = artifact;
    return {
      ...session,
      title: source.title?.trim() || session.title,
      comments: session.comments ?? [],
      capabilities: { approve: false, requestChanges: false, submitComments: true },
    };
  }

  refresh(session: ReviewSession): Promise<ReviewSession> {
    return this.load(session.source);
  }

  async loadFileDiff(session: ReviewSession, file: ReviewSession["files"][number]) {
    return { file, oldText: null, newText: null, patch: this.patches.get(`${session.id}:${file.path}`) };
  }

  async submit(session: ReviewSession, submission: ReviewSubmission): Promise<ReviewSubmissionResult> {
    if (session.source.kind !== "agent") throw new Error("This provider only submits agent feedback");
    if (submission.event !== "comment") throw new Error("Agent reviews support only feedback comments");
    const result = await invoke<AgentFeedbackResult>("submit_agent_review", {
      reviewId: session.source.reviewId,
      submission: {
        body: submission.body,
        event: submission.event,
        commitId: session.head.sha,
        comments: submission.comments.filter((comment) => comment.state === "pending").map((comment) => ({
          ...normalizeCommentAnchor(comment), body: comment.body,
        })),
      },
    });
    return { id: result.id };
  }
}
