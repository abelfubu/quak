import type { ReviewProvider, ReviewSession, ReviewSource, ReviewSubmission } from "@quak/review-core";
import type { ReviewThread } from "@quak/review-core";
import { AgentReviewProvider } from "./AgentReviewProvider";
import { GithubReviewProvider } from "./GithubReviewProvider";

/** Routes transport operations without leaking provider branches into workspace state. */
export class RoutingReviewProvider implements ReviewProvider {
  constructor(
    private readonly github = new GithubReviewProvider(),
    private readonly agent = new AgentReviewProvider(),
  ) {}

  private forSource(source: ReviewSource): ReviewProvider {
    return source.kind === "github" ? this.github : this.agent;
  }

  load(source: ReviewSource) {
    return this.forSource(source).load(source);
  }

  refresh(session: ReviewSession) {
    return this.forSource(session.source).refresh(session);
  }

  loadFileDiff(session: ReviewSession, file: ReviewSession["files"][number]) {
    return this.forSource(session.source).loadFileDiff(session, file);
  }

  submit(session: ReviewSession, submission: ReviewSubmission) {
    return this.forSource(session.source).submit(session, submission);
  }

  async replyToThread(session: ReviewSession, threadId: string, body: string): Promise<ReviewThread> {
    const provider = this.forSource(session.source);
    if (!provider.replyToThread) throw new Error("This review provider does not support thread replies");
    return provider.replyToThread(session, threadId, body);
  }

  async updateComment(session: ReviewSession, commentId: string, body: string): Promise<void> {
    const provider = this.forSource(session.source);
    if (!provider.updateComment) throw new Error("This review provider does not support editing submitted comments");
    return provider.updateComment(session, commentId, body);
  }

  async deleteComment(session: ReviewSession, commentId: string): Promise<void> {
    const provider = this.forSource(session.source);
    if (!provider.deleteComment) throw new Error("This review provider does not support deleting submitted comments");
    return provider.deleteComment(session, commentId);
  }
}
