import { describe, it, expect } from "vitest";
import { resolvePrStatus } from "./status";
import type { PullRequest } from "./types";

const pr = (patch: Partial<PullRequest> = {}): PullRequest => ({
  id: "quak/suite#1", repo: "quak/suite", number: 1, title: "Test", author: "ada",
  headRef: "feature", baseRef: "main", state: "OPEN", isDraft: false,
  mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: "",
  unresolvedThreads: 0, unresolvedThreadAuthors: [], reviewRequestedAt: null, additions: 1, deletions: 1, changedFiles: 1, commentsCount: 0,
  comments: [], labels: [],
  checks: "SUCCESS", checkCounts: { passed: 3, failed: 0, running: 0, cancelled: 0, total: 3 },
  approvedBy: [], changesBy: [], requestedReviewers: [], url: "https://example.test/pr/1",
  createdAt: "", updatedAt: "", body: "", sectionIds: [], ...patch,
});

describe("old gh-inbox status priority", () => {
  it("prioritizes draft, conflicts, failed and running checks", () => {
    expect(resolvePrStatus(pr({ isDraft: true }), false).text).toBe("Draft");
    expect(resolvePrStatus(pr({ mergeable: "CONFLICTING" }), false).text).toBe("Conflicts");
    expect(resolvePrStatus(pr({ checkCounts: { passed: 1, failed: 2, running: 1, cancelled: 0, total: 4 } }), false).text).toBe("2 checks failing");
    expect(resolvePrStatus(pr({ isDraft: true, checkCounts: { passed: 37, failed: 1, running: 0, cancelled: 0, total: 38 } }), false).text).toBe("1 check failing");
    expect(resolvePrStatus(pr({ checks: "PENDING", checkCounts: { passed: 37, failed: 1, running: 0, cancelled: 0, total: 38 } }), false).showCi).toBe(true);
    expect(resolvePrStatus(pr({ checkCounts: { passed: 1, failed: 0, running: 2, cancelled: 0, total: 3 } }), false).text).toBe("CI running");
  });

  it("preserves review and merge-state priority", () => {
    expect(resolvePrStatus(pr({ checkCounts: { passed: 0, failed: 0, running: 0, cancelled: 0, total: 0 }, reviewDecision: "CHANGES_REQUESTED" }), false).text).toBe("Changes requested");
    expect(resolvePrStatus(pr({ mergeStateStatus: "BLOCKED" }), false).text).toBe("Blocked");
    expect(resolvePrStatus(pr({ mergeStateStatus: "BEHIND" }), false).text).toBe("Behind base");
    expect(resolvePrStatus(pr({ reviewDecision: "APPROVED" }), true).text).toBe("Ready to merge");
    expect(resolvePrStatus(pr(), true).text).toBe("Ready to merge");
    expect(resolvePrStatus(pr(), false).text).toBe("Ready to merge");
  });

  it("shows approved consistently across author and review queues", () => {
    const approved = pr({ approvedBy: ["ada"] });
    expect(resolvePrStatus(approved, false).text).toBe("Ready to merge");
    expect(resolvePrStatus(approved, true).text).toBe("Ready to merge");
    expect(resolvePrStatus(pr({ reviewDecision: "APPROVED" }), false).text).toBe("Ready to merge");
    expect(resolvePrStatus(approved, false).showCi).toBe(false);
  });
});
