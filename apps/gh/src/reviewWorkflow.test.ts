import { describe, it, expect } from "vitest";
import {
  canMerge,
  chooseMergeMethod,
  commentDraftKey,
  getCommentDraftsForPr,
  getMarkReadyEligibility,
  getMergeEligibility,
  getReviewSubmissionEligibility,
  MAX_INLINE_DRAFTS,
  parseCommentDrafts,
  pruneCommentDrafts,
  readCommentDrafts,
  removeCommentDraft,
  restoreCommentDrafts,
  saveCommentDraft,
  writeCommentDrafts,
  COMMENT_DRAFTS_STORAGE_KEY,
  MERGE_MESSAGES,
  READY_CHANGES_REQUESTED_MESSAGE,
  READY_NOT_DRAFT_MESSAGE,
  REVIEW_EMPTY_COMMENT_MESSAGE,
  REVIEW_PENDING_CHECKS_MESSAGE,
  REVIEW_REQUEST_CHANGES_BODY_MESSAGE,
  type BranchMergePolicy,
  type DraftStorage,
  type InlineCommentDraft,
} from "./reviewWorkflow";
import type { PullRequest } from "./types";

const pr = (patch: Partial<PullRequest> = {}): PullRequest => ({
  id: "quak/suite#1", repo: "quak/suite", number: 1, title: "Test", author: "ada",
  headRef: "feature", baseRef: "main", state: "OPEN", isDraft: false,
  mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: "",
  unresolvedThreads: 0, additions: 1, deletions: 1, changedFiles: 1, commentsCount: 0,
  comments: [], labels: [],
  checks: "SUCCESS", checkCounts: { passed: 3, failed: 0, running: 0, cancelled: 0, total: 3 },
  approvedBy: [], changesBy: [], requestedReviewers: [], url: "https://example.test/pr/1",
  createdAt: "", updatedAt: "", body: "", sectionIds: [], ...patch,
});

const blockedPr = (patch: Partial<PullRequest> = {}): PullRequest =>
  pr({ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED", ...patch });

const draft = (patch: Partial<InlineCommentDraft> = {}): InlineCommentDraft => ({
  id: "d1",
  repo: "quak/db",
  number: 7,
  body: "Looks off by one",
  path: "src/query.ts",
  line: 12,
  side: "RIGHT",
  threadId: "T1",
  createdAt: 1_000,
  updatedAt: 1_000,
  ...patch,
});

function memoryStorage(initial: Record<string, string> = {}): DraftStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => { data[key] = value; },
  };
}

describe("merge eligibility", () => {
  it("allows a clean open PR", () => {
    const result = getMergeEligibility(pr());
    expect(result).toEqual({ eligible: true, blockers: [], canForce: false, requiresHeadMatch: false });
    expect(canMerge(pr())).toBe(true);
  });

  it.each([
    [{ isDraft: true }, "DRAFT", MERGE_MESSAGES.DRAFT],
    [{ state: "CLOSED" }, "CLOSED", MERGE_MESSAGES.CLOSED],
    [{ mergeable: "CONFLICTING" }, "CONFLICTS", MERGE_MESSAGES.CONFLICTS],
    [{ mergeable: "NOT_READY" }, "NOT_MERGEABLE", MERGE_MESSAGES.NOT_MERGEABLE],
    [{ mergeable: "UNKNOWN" }, "UNKNOWN", MERGE_MESSAGES.UNKNOWN],
    [{ checks: "FAILURE", checkCounts: { passed: 1, failed: 2, running: 0, cancelled: 0, total: 3 } }, "CHECKS_FAILED", MERGE_MESSAGES.CHECKS_FAILED],
    [{ checks: "PENDING", checkCounts: { passed: 1, failed: 0, running: 2, cancelled: 0, total: 3 } }, "CHECKS_RUNNING", MERGE_MESSAGES.CHECKS_RUNNING],
    [{ unresolvedThreads: 1 }, "UNRESOLVED_THREADS", MERGE_MESSAGES.UNRESOLVED_THREADS],
    [{ mergeStateStatus: "UNSTABLE" }, "UNSTABLE", MERGE_MESSAGES.UNSTABLE],
    [{ mergeStateStatus: "DISABLED" }, "DISABLED", MERGE_MESSAGES.DISABLED],
    [{ mergeStateStatus: "HAS_HOOKS" }, "HAS_HOOKS", MERGE_MESSAGES.HAS_HOOKS],
  ] as const)("blocks %o with code %s", (patch, code, message) => {
    const result = getMergeEligibility(pr(patch));
    expect(result.eligible).toBe(false);
    expect(result.blockers).toContainEqual({ code, message });
    expect(canMerge(pr(patch))).toBe(false);
  });

  it("blocks UNKNOWN merge state until GitHub computes it", () => {
    const result = getMergeEligibility(pr({ mergeStateStatus: "UNKNOWN" }));
    expect(result.eligible).toBe(false);
    expect(result.blockers.map((b) => b.code)).toContain("UNKNOWN");
    expect(result.blockers.find((b) => b.code === "UNKNOWN")?.message).toBe(MERGE_MESSAGES.UNKNOWN);
  });

  it("allows forcing BLOCKED only when there are no failed or running checks", () => {
    const blocked = blockedPr();
    const unforced = getMergeEligibility(blocked);
    expect(unforced.eligible).toBe(false);
    expect(unforced.canForce).toBe(true);
    expect(unforced.blockers).toEqual([{ code: "BLOCKED", message: MERGE_MESSAGES.BLOCKED }]);

    expect(getMergeEligibility(blocked, { force: true }).eligible).toBe(true);
    expect(canMerge(blocked, { force: true })).toBe(true);

    const failing = blockedPr({
      checks: "FAILURE",
      checkCounts: { passed: 1, failed: 1, running: 0, cancelled: 0, total: 2 },
    });
    expect(getMergeEligibility(failing).canForce).toBe(false);
    const forcedFailing = getMergeEligibility(failing, { force: true });
    expect(forcedFailing.eligible).toBe(false);
    expect(forcedFailing.blockers.map((b) => b.code)).toEqual(["CHECKS_FAILED", "BLOCKED"]);

    const running = blockedPr({
      checks: "PENDING",
      checkCounts: { passed: 1, failed: 0, running: 1, cancelled: 0, total: 2 },
    });
    expect(getMergeEligibility(running, { force: true }).eligible).toBe(false);
    expect(getMergeEligibility(running, { force: true }).canForce).toBe(false);
  });

  it("does not let force bypass drafts, conflicts, or unresolved threads", () => {
    for (const patch of [{ isDraft: true }, { mergeable: "CONFLICTING" }, { unresolvedThreads: 2 }]) {
      const candidate = blockedPr(patch);
      expect(getMergeEligibility(candidate).canForce).toBe(false);
      expect(getMergeEligibility(candidate, { force: true }).eligible).toBe(false);
    }
  });

  it.each(["BEHIND", "DIRTY"] as const)(
    "requires head match for %s and returns an informative message",
    (status) => {
      const candidate = pr({ mergeStateStatus: status });
      const unconfirmed = getMergeEligibility(candidate);
      expect(unconfirmed.eligible).toBe(false);
      expect(unconfirmed.requiresHeadMatch).toBe(true);
      expect(unconfirmed.blockers).toEqual([{ code: status, message: MERGE_MESSAGES[status] }]);

      const confirmed = getMergeEligibility(candidate, { requireHeadMatch: true });
      expect(confirmed.eligible).toBe(true);
      expect(confirmed.requiresHeadMatch).toBe(true);
    }
  );
});

describe("chooseMergeMethod", () => {
  const allAllowed: BranchMergePolicy = {
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: true,
    protected: true,
  };

  it("uses an allowed requested method when protected", () => {
    expect(chooseMergeMethod(allAllowed, "squash")).toBe("squash");
    expect(chooseMergeMethod(allAllowed, "rebase")).toBe("rebase");
  });

  it("falls back to merge > squash > rebase priority", () => {
    expect(chooseMergeMethod(allAllowed)).toBe("merge");
    expect(chooseMergeMethod(allAllowed, null)).toBe("merge");
    expect(chooseMergeMethod({ mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: true })).toBe("squash");
    expect(chooseMergeMethod({ mergeCommitAllowed: false, squashMergeAllowed: false, rebaseMergeAllowed: true })).toBe("rebase");
  });

  it("rejects a requested method disallowed by branch protection", () => {
    const squashOnly = { mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: false, protected: true };
    expect(() => chooseMergeMethod(squashOnly, "merge")).toThrow("Branch protection does not allow merge merges.");
    expect(() => chooseMergeMethod(squashOnly, "rebase")).toThrow("Branch protection does not allow rebase merges.");
  });

  it("throws the old gh-inbox error when no merge method is allowed", () => {
    const none = { mergeCommitAllowed: false, squashMergeAllowed: false, rebaseMergeAllowed: false };
    expect(() => chooseMergeMethod(none)).toThrow("Repository does not allow merge, squash, or rebase merges.");
  });
});

describe("Mark Ready eligibility", () => {
  it("rejects non-draft PRs with the exact message", () => {
    expect(getMarkReadyEligibility(pr())).toEqual({
      eligible: false,
      message: READY_NOT_DRAFT_MESSAGE,
    });
  });

  it("excludes changes-requested drafts unless forced", () => {
    const draftPr = pr({ isDraft: true, reviewDecision: "CHANGES_REQUESTED" });
    expect(getMarkReadyEligibility(draftPr)).toEqual({
      eligible: false,
      message: READY_CHANGES_REQUESTED_MESSAGE,
    });
    expect(getMarkReadyEligibility(draftPr, { force: true })).toEqual({
      eligible: true,
      message: null,
    });
  });

  it("allows clean draft PRs", () => {
    expect(getMarkReadyEligibility(pr({ isDraft: true, reviewDecision: "REVIEW_REQUIRED" }))).toEqual({
      eligible: true,
      message: null,
    });
  });
});

describe("review submission eligibility", () => {
  it("rejects COMMENT with an empty or whitespace body", () => {
    expect(getReviewSubmissionEligibility(pr(), { event: "COMMENT", body: "" })).toEqual({
      eligible: false,
      canForce: false,
      message: REVIEW_EMPTY_COMMENT_MESSAGE,
    });
    expect(getReviewSubmissionEligibility(pr(), { event: "COMMENT", body: "   \n" }, { force: true }).eligible).toBe(false);
  });

  it("requires a body for REQUEST_CHANGES", () => {
    expect(getReviewSubmissionEligibility(pr(), { event: "REQUEST_CHANGES", body: "  " })).toEqual({
      eligible: false,
      canForce: false,
      message: REVIEW_REQUEST_CHANGES_BODY_MESSAGE,
    });
    expect(getReviewSubmissionEligibility(pr(), { event: "REQUEST_CHANGES", body: "Fix null check" }).eligible).toBe(true);
  });

  it("allows empty APPROVE bodies", () => {
    expect(getReviewSubmissionEligibility(pr(), { event: "APPROVE", body: "" }).eligible).toBe(true);
  });

  it("blocks pending/running checks without force, and lets force override only those", () => {
    const running = pr({
      checks: "PENDING",
      checkCounts: { passed: 1, failed: 0, running: 2, cancelled: 0, total: 3 },
    });
    expect(getReviewSubmissionEligibility(running, { event: "APPROVE", body: "" })).toEqual({
      eligible: false,
      canForce: true,
      message: REVIEW_PENDING_CHECKS_MESSAGE,
    });
    expect(getReviewSubmissionEligibility(running, { event: "APPROVE", body: "" }, { force: true })).toEqual({
      eligible: true,
      canForce: true,
      message: null,
    });

    const failedAndRunning = pr({
      checks: "PENDING",
      checkCounts: { passed: 0, failed: 1, running: 1, cancelled: 0, total: 2 },
    });
    const forced = getReviewSubmissionEligibility(failedAndRunning, { event: "APPROVE", body: "" }, { force: true });
    expect(forced.eligible).toBe(false);
    expect(forced.canForce).toBe(false);
  });
});

describe("comment draft storage helpers", () => {
  it("keys drafts by repo#number and preserves them across saves", () => {
    const storage = memoryStorage();
    expect(commentDraftKey("quak/db", 7)).toBe("quak/db#7");

    saveCommentDraft(storage, draft({ id: "d1", body: "first" }));
    saveCommentDraft(storage, draft({ id: "d2", number: 9, threadId: "T2", body: "other PR" }));
    saveCommentDraft(storage, draft({ id: "d1", body: "edited", updatedAt: 2_000 }));

    const loaded = readCommentDrafts(storage);
    expect(getCommentDraftsForPr(loaded, "quak/db", 7).map((d) => d.body)).toEqual(["edited"]);
    expect(getCommentDraftsForPr(loaded, "quak/db", 9)).toHaveLength(1);
    expect(JSON.parse(storage.data[COMMENT_DRAFTS_STORAGE_KEY])).toEqual(loaded);
  });

  it("prunes the oldest inline drafts beyond 2000", () => {
    const storage = memoryStorage();
    const seeded = Array.from({ length: MAX_INLINE_DRAFTS + 24 }, (_, i) => draft({
      id: `d${i}`, number: i % 2 === 0 ? 7 : 8, createdAt: i, updatedAt: i,
    }));
    storage.data[COMMENT_DRAFTS_STORAGE_KEY] = JSON.stringify({
      "quak/db#7": seeded.filter((item) => item.number === 7),
      "quak/db#8": seeded.filter((item) => item.number === 8),
    });
    saveCommentDraft(storage, draft({ id: `d${MAX_INLINE_DRAFTS + 24}`, number: 7, createdAt: MAX_INLINE_DRAFTS + 24, updatedAt: MAX_INLINE_DRAFTS + 24 }));
    const loaded = readCommentDrafts(storage);
    const all = [...getCommentDraftsForPr(loaded, "quak/db", 7), ...getCommentDraftsForPr(loaded, "quak/db", 8)];
    expect(all).toHaveLength(MAX_INLINE_DRAFTS);
    expect(all.some((d) => d.id === "d0")).toBe(false);
    expect(all.some((d) => d.id === "d24")).toBe(false);
    expect(all.some((d) => d.id === `d${MAX_INLINE_DRAFTS + 24}`)).toBe(true);
  });

  it("removes a single draft and cleans up empty PR keys", () => {
    const storage = memoryStorage();
    saveCommentDraft(storage, draft({ id: "d1" }));
    saveCommentDraft(storage, draft({ id: "d2" }));
    removeCommentDraft(storage, "quak/db", 7, "d1");
    expect(getCommentDraftsForPr(readCommentDrafts(storage), "quak/db", 7).map((d) => d.id)).toEqual(["d2"]);

    const emptied = removeCommentDraft(storage, "quak/db", 7, "d2");
    expect(emptied).toEqual({});
    expect(storage.data[COMMENT_DRAFTS_STORAGE_KEY]).toBe("{}");
  });

  it("validates persisted shape and ignores malformed data without throwing", () => {
    expect(parseCommentDrafts(null)).toEqual({});
    expect(parseCommentDrafts("not json")).toEqual({});
    expect(parseCommentDrafts("[]")).toEqual({});
    expect(parseCommentDrafts("null")).toEqual({});
    expect(parseCommentDrafts(JSON.stringify({
      "quak/db#7": [
        draft({ id: "ok" }),
        { ...draft({ id: "bad-line" }), line: 0 },
        { ...draft({ id: "bad-side" }), side: "MIDDLE" },
        { ...draft({ id: "bad-time" }), updatedAt: Number.NaN },
        null,
      ],
      "other": "broken",
    }))).toEqual({ "quak/db#7": [draft({ id: "ok" })] });
  });

  it("handles missing or throwing storage without throwing", () => {
    expect(readCommentDrafts(null)).toEqual({});
    const broken: DraftStorage = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("quota"); },
    };
    expect(readCommentDrafts(broken)).toEqual({});
    expect(writeCommentDrafts(broken, { "quak/db#7": [draft()] })).toEqual({ "quak/db#7": [draft()] });
    expect(pruneCommentDrafts({}, -5)).toEqual({});
  });
});

describe("restoreCommentDrafts", () => {
  it("restores matching drafts and reports missing and changed threads without throwing", () => {
    const unchanged = draft({ id: "same", threadId: "T1" });
    const movedLine = draft({ id: "line", threadId: "T2", line: 10 });
    const movedPath = draft({ id: "path", threadId: "T3", path: "src/old.ts" });
    const deletedThread = draft({ id: "gone", threadId: "T4" });
    const removedFile = draft({ id: "file", threadId: null, path: "src/deleted.ts", line: 3 });
    const keptFile = draft({ id: "kept-file", threadId: null, path: "src/query.ts", line: 20 });

    const result = restoreCommentDrafts(
      [unchanged, movedLine, movedPath, deletedThread, removedFile, keptFile],
      {
        threads: [
          { id: "T1", path: "src/query.ts", line: 12 },
          { id: "T2", path: "src/query.ts", line: 14 },
          { id: "T3", path: "src/new.ts", line: 8 },
        ],
        paths: ["src/query.ts"],
      }
    );

    expect(result.restored.map((d) => d.id)).toEqual(["same", "kept-file"]);
    expect(result.missing.map((d) => d.id)).toEqual(["gone", "file"]);
    expect(result.conflicts.map((c) => [c.draft.id, c.reason])).toEqual([
      ["line", "line-changed"],
      ["path", "path-changed"],
    ]);
    expect(result.conflicts[0].message).toContain("line 10 to 14");
  });

  it("handles nullish or malformed restore input without throwing", () => {
    expect(restoreCommentDrafts(null)).toEqual({ restored: [], missing: [], conflicts: [] });
    expect(restoreCommentDrafts([null as unknown as InlineCommentDraft, draft()], {
      threads: [{ id: "T1", path: "src/query.ts", line: 12 }],
    })).toEqual({
      restored: [draft()],
      missing: [],
      conflicts: [],
    });
  });
});
