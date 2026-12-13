import type { PullRequest } from "./types";

export function filterPullRequests(prs: PullRequest[], sectionId: string, query: string) {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return prs.filter((pr) => {
    if (!pr.sectionIds.includes(sectionId)) return false;
    const text = `${pr.repo} ${pr.title} ${pr.author} ${pr.headRef} ${pr.baseRef} ${pr.body} ${(pr.comments ?? []).join(" ")} ${(pr.labels ?? []).join(" ")} ${(pr.approvedBy ?? []).join(" ")} ${(pr.changesBy ?? []).join(" ")} ${(pr.requestedReviewers ?? []).join(" ")} ${(pr.inlineComments ?? []).map((comment) => `${comment.path} ${comment.body} ${comment.author ?? ""}`).join(" ")}`.toLowerCase();
    return tokens.every((token) => /^#?\d+$/.test(token)
      ? String(pr.number) === (token.startsWith("#") ? token.slice(1) : token)
      : text.includes(token));
  });
}
