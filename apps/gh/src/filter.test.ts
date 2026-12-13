import { it, expect } from "vitest";
import { filterPullRequests } from "./filter";
import type { PullRequest } from "./types";

const pr = {
  id: "quak/suite#42", repo: "quak/suite", number: 42, title: "Improve inbox",
  author: "ada", headRef: "feature/cafe", baseRef: "main", body: "Database notes",
  state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN",
  reviewDecision: "", unresolvedThreads: 0, unresolvedThreadAuthors: [], reviewRequestedAt: null, additions: 1, deletions: 1, changedFiles: 1,
  commentsCount: 1, checks: "SUCCESS",
  checkCounts: { passed: 1, failed: 0, running: 0, cancelled: 0, total: 1 },
  url: "https://example.test/pr/42", createdAt: "", updatedAt: "",
  labels: ["enhancement"], comments: ["Needs a review from Zoe"], approvedBy: [],
  changesBy: [], requestedReviewers: ["@quak/reviewers"], sectionIds: ["mine"],
} as PullRequest;

it("matches numbers, labels, branches, comments, and multiple tokens", () => {
  for (const query of ["42", "#42", "enhancement", "cafe", "zoe", "quak enhancement", "database #42"]) {
    expect(filterPullRequests([pr], "mine", query), query).toHaveLength(1);
  }
  expect(filterPullRequests([pr], "mine", "enhancement missing")).toHaveLength(0);
  expect(filterPullRequests([pr], "review", "42")).toHaveLength(0);
});
