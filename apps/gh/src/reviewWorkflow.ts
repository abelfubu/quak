import type { PullRequest } from "./types";

export const MAX_INLINE_DRAFTS = 2000;
export const COMMENT_DRAFTS_STORAGE_KEY = "quak-gh-comment-drafts";

export const MERGE_MESSAGES = {
  DRAFT: "Draft pull requests cannot be merged.",
  CLOSED: "Closed pull requests cannot be merged.",
  CONFLICTS: "Pull request has merge conflicts.",
  NOT_MERGEABLE: "Pull request is not mergeable.",
  CHECKS_FAILED: "Pull request has failing checks.",
  CHECKS_RUNNING: "Pull request has running checks.",
  UNRESOLVED_THREADS: "Pull request has unresolved review threads.",
  UNSTABLE: "Pull request has an unstable merge state (failing or pending checks).",
  DISABLED: "Merging is disabled for this pull request.",
  HAS_HOOKS: "Pull request has pre-receive hooks (HAS_HOOKS) and cannot be merged.",
  UNKNOWN: "GitHub is still computing mergeability; try again shortly.",
  BLOCKED: "Pull request is blocked by branch protection.",
  BEHIND: "Pull request is behind the base branch; update the branch or confirm the current head before merging.",
  DIRTY: "Pull request cannot be cleanly merged (DIRTY); resolve conflicts or confirm the current head before merging.",
} as const;

export const READY_NOT_DRAFT_MESSAGE = "Only draft pull requests can be marked ready.";
export const READY_CHANGES_REQUESTED_MESSAGE =
  "Pull request has requested changes; resolve them before marking ready, or use force.";

export const REVIEW_EMPTY_COMMENT_MESSAGE = "A comment review requires a non-empty body.";
export const REVIEW_REQUEST_CHANGES_BODY_MESSAGE = "Requesting changes requires a review body.";
export const REVIEW_PENDING_CHECKS_MESSAGE =
  "Checks are still pending or running; use force to submit the review anyway.";

export type MergeBlockerCode =
  | "DRAFT"
  | "CLOSED"
  | "CONFLICTS"
  | "NOT_MERGEABLE"
  | "CHECKS_FAILED"
  | "CHECKS_RUNNING"
  | "UNRESOLVED_THREADS"
  | "UNSTABLE"
  | "DISABLED"
  | "HAS_HOOKS"
  | "UNKNOWN"
  | "BLOCKED"
  | "BEHIND"
  | "DIRTY";

export interface MergeBlocker {
  code: MergeBlockerCode;
  message: string;
}

export interface MergeEligibilityOptions {
  force?: boolean;
  requireHeadMatch?: boolean;
}

export interface MergeEligibility {
  eligible: boolean;
  blockers: MergeBlocker[];
  canForce: boolean;
  requiresHeadMatch: boolean;
}

export function getMergeEligibility(
  pr: PullRequest,
  options: MergeEligibilityOptions = {}
): MergeEligibility {
  const blockers: MergeBlocker[] = [];
  const add = (code: MergeBlockerCode) => blockers.push({ code, message: MERGE_MESSAGES[code] });

  if (pr.isDraft) add("DRAFT");
  if (pr.state.toUpperCase() !== "OPEN") add("CLOSED");
  if (pr.mergeable === "CONFLICTING") add("CONFLICTS");
  else if (pr.mergeable !== "MERGEABLE") add(pr.mergeable === "UNKNOWN" ? "UNKNOWN" : "NOT_MERGEABLE");

  if (pr.checkCounts.failed > 0) add("CHECKS_FAILED");
  if (pr.checkCounts.running > 0) add("CHECKS_RUNNING");
  if (pr.unresolvedThreads > 0) add("UNRESOLVED_THREADS");

  switch (pr.mergeStateStatus) {
    case "UNSTABLE":
    case "DISABLED":
    case "HAS_HOOKS":
    case "UNKNOWN":
      add(pr.mergeStateStatus);
      break;
    default:
      break;
  }

  const canForce =
    pr.mergeStateStatus === "BLOCKED" &&
    pr.checkCounts.failed === 0 &&
    pr.checkCounts.running === 0 &&
    !pr.isDraft &&
    pr.state.toUpperCase() === "OPEN" &&
    pr.mergeable === "MERGEABLE" &&
    pr.unresolvedThreads === 0;

  if (pr.mergeStateStatus === "BLOCKED" && !(options.force === true && canForce)) {
    add("BLOCKED");
  }

  const requiresHeadMatch =
    pr.mergeStateStatus === "BEHIND" || pr.mergeStateStatus === "DIRTY";
  if (pr.mergeStateStatus === "BEHIND" && options.requireHeadMatch !== true) add("BEHIND");
  if (pr.mergeStateStatus === "DIRTY" && options.requireHeadMatch !== true) add("DIRTY");

  return { eligible: blockers.length === 0, blockers, canForce, requiresHeadMatch };
}

export function canMerge(pr: PullRequest, options: MergeEligibilityOptions = {}): boolean {
  return getMergeEligibility(pr, options).eligible;
}

export type MergeMethod = "merge" | "squash" | "rebase";

export interface BranchMergePolicy {
  mergeCommitAllowed: boolean;
  squashMergeAllowed: boolean;
  rebaseMergeAllowed: boolean;
  protected?: boolean;
}

const MERGE_METHOD_PRIORITY: readonly MergeMethod[] = ["merge", "squash", "rebase"];

function isMethodAllowed(policy: BranchMergePolicy, method: MergeMethod): boolean {
  switch (method) {
    case "merge":
      return policy.mergeCommitAllowed;
    case "squash":
      return policy.squashMergeAllowed;
    case "rebase":
      return policy.rebaseMergeAllowed;
  }
}

export function chooseMergeMethod(
  branchPolicy: BranchMergePolicy,
  requested?: MergeMethod | null
): MergeMethod {
  if (requested != null) {
    if (isMethodAllowed(branchPolicy, requested)) return requested;
    throw new Error(`Branch protection does not allow ${requested} merges.`);
  }
  const preferred = MERGE_METHOD_PRIORITY.find((method) => isMethodAllowed(branchPolicy, method));
  if (!preferred) {
    throw new Error("Repository does not allow merge, squash, or rebase merges.");
  }
  return preferred;
}

export interface MarkReadyEligibility {
  eligible: boolean;
  message: string | null;
}

export function getMarkReadyEligibility(
  pr: PullRequest,
  options: { force?: boolean } = {}
): MarkReadyEligibility {
  if (!pr.isDraft) return { eligible: false, message: READY_NOT_DRAFT_MESSAGE };
  if (pr.reviewDecision === "CHANGES_REQUESTED" && !options.force) {
    return { eligible: false, message: READY_CHANGES_REQUESTED_MESSAGE };
  }
  return { eligible: true, message: null };
}

export type ReviewEvent = "COMMENT" | "APPROVE" | "REQUEST_CHANGES";

export interface ReviewSubmissionInput {
  event: ReviewEvent;
  body: string;
  hasInlineComments?: boolean;
}

export interface ReviewSubmissionEligibility {
  eligible: boolean;
  canForce: boolean;
  message: string | null;
}

export function getReviewSubmissionEligibility(
  pr: PullRequest,
  input: ReviewSubmissionInput,
  options: { force?: boolean } = {}
): ReviewSubmissionEligibility {
  const body = input.body.trim();
  if (input.event === "COMMENT" && body.length === 0 && !input.hasInlineComments) {
    return { eligible: false, canForce: false, message: REVIEW_EMPTY_COMMENT_MESSAGE };
  }
  if (input.event === "REQUEST_CHANGES" && body.length === 0) {
    return { eligible: false, canForce: false, message: REVIEW_REQUEST_CHANGES_BODY_MESSAGE };
  }

  const pendingOrRunning =
    pr.checkCounts.running > 0 || pr.checks.toUpperCase() === "PENDING";
  if (pendingOrRunning) {
    const canForce = pr.checkCounts.failed === 0;
    if (options.force === true && canForce) return { eligible: true, canForce, message: null };
    return { eligible: false, canForce, message: REVIEW_PENDING_CHECKS_MESSAGE };
  }

  return { eligible: true, canForce: false, message: null };
}

export type CommentDraftSide = "LEFT" | "RIGHT";

export interface InlineCommentDraft {
  id: string;
  repo: string;
  number: number;
  body: string;
  path: string;
  line: number;
  side?: CommentDraftSide;
  threadId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export type CommentDraftStore = Record<string, InlineCommentDraft[]>;

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function commentDraftKey(repo: string, number: number): string {
  return `${repo}#${number}`;
}

export function isInlineCommentDraft(value: unknown): value is InlineCommentDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.id === "string" &&
    draft.id.trim().length > 0 &&
    typeof draft.repo === "string" &&
    draft.repo.trim().length > 0 &&
    Number.isInteger(draft.number) &&
    (draft.number as number) > 0 &&
    typeof draft.body === "string" &&
    typeof draft.path === "string" &&
    Number.isInteger(draft.line) &&
    (draft.line as number) >= 1 &&
    (draft.side === undefined || draft.side === "LEFT" || draft.side === "RIGHT") &&
    (draft.threadId === undefined || draft.threadId === null || typeof draft.threadId === "string") &&
    typeof draft.createdAt === "number" &&
    Number.isFinite(draft.createdAt) &&
    typeof draft.updatedAt === "number" &&
    Number.isFinite(draft.updatedAt)
  );
}

export function pruneCommentDrafts(
  store: CommentDraftStore,
  limit = MAX_INLINE_DRAFTS
): CommentDraftStore {
  const max = Math.max(0, Math.floor(limit));
  const all: InlineCommentDraft[] = [];
  for (const drafts of Object.values(store)) {
    if (!Array.isArray(drafts)) continue;
    for (const draft of drafts) {
      if (isInlineCommentDraft(draft)) all.push(draft);
    }
  }
  all.sort((a, b) => a.updatedAt - b.updatedAt || a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  const grouped: CommentDraftStore = {};
  for (const draft of all.slice(Math.max(0, all.length - max))) {
    const key = commentDraftKey(draft.repo, draft.number);
    (grouped[key] ??= []).push(draft);
  }
  return grouped;
}

export function parseCommentDrafts(raw: string | null): CommentDraftStore {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return pruneCommentDrafts(parsed as CommentDraftStore);
  } catch {
    return {};
  }
}

export function readCommentDrafts(storage: DraftStorage | null | undefined): CommentDraftStore {
  if (!storage) return {};
  try {
    return parseCommentDrafts(storage.getItem(COMMENT_DRAFTS_STORAGE_KEY));
  } catch {
    return {};
  }
}

export function writeCommentDrafts(
  storage: DraftStorage | null | undefined,
  store: CommentDraftStore
): CommentDraftStore {
  const pruned = pruneCommentDrafts(store);
  if (storage) {
    try {
      storage.setItem(COMMENT_DRAFTS_STORAGE_KEY, JSON.stringify(pruned));
    } catch {
      // Keep the in-memory result when storage is full or unavailable.
    }
  }
  return pruned;
}

export function getCommentDraftsForPr(
  store: CommentDraftStore | null | undefined,
  repo: string,
  number: number
): InlineCommentDraft[] {
  if (!store) return [];
  const drafts = store[commentDraftKey(repo, number)];
  return Array.isArray(drafts) ? drafts.filter(isInlineCommentDraft) : [];
}

export function saveCommentDraft(
  storage: DraftStorage | null | undefined,
  draft: InlineCommentDraft
): CommentDraftStore {
  const store = readCommentDrafts(storage);
  const key = commentDraftKey(draft.repo, draft.number);
  const existing = store[key] ?? [];
  const index = existing.findIndex((item) => item.id === draft.id);
  store[key] = index >= 0
    ? existing.map((item, i) => (i === index ? draft : item))
    : [...existing, draft];
  return writeCommentDrafts(storage, store);
}

export function removeCommentDraft(
  storage: DraftStorage | null | undefined,
  repo: string,
  number: number,
  draftId: string
): CommentDraftStore {
  const store = readCommentDrafts(storage);
  const key = commentDraftKey(repo, number);
  const remaining = (store[key] ?? []).filter((item) => item.id !== draftId);
  if (remaining.length > 0) store[key] = remaining;
  else delete store[key];
  return writeCommentDrafts(storage, store);
}

export interface ReviewThreadSnapshot {
  id: string;
  path?: string | null;
  line?: number | null;
  isResolved?: boolean;
}

export interface CommentRestoreContext {
  threads?: readonly ReviewThreadSnapshot[];
  paths?: readonly string[];
}

export type CommentDraftConflictReason = "thread-changed" | "path-changed" | "line-changed";

export interface CommentDraftConflict {
  draft: InlineCommentDraft;
  reason: CommentDraftConflictReason;
  message: string;
}

export interface CommentDraftRestoreResult {
  restored: InlineCommentDraft[];
  missing: InlineCommentDraft[];
  conflicts: CommentDraftConflict[];
}

export function restoreCommentDrafts(
  drafts: readonly InlineCommentDraft[] | null | undefined,
  current: CommentRestoreContext = {}
): CommentDraftRestoreResult {
  const restored: InlineCommentDraft[] = [];
  const missing: InlineCommentDraft[] = [];
  const conflicts: CommentDraftConflict[] = [];
  if (!Array.isArray(drafts)) return { restored, missing, conflicts };

  const threadList = Array.isArray(current.threads) ? current.threads : [];
  const threads = new Map<string, ReviewThreadSnapshot>();
  for (const thread of threadList) {
    if (thread && typeof thread.id === "string" && !threads.has(thread.id)) {
      threads.set(thread.id, thread);
    }
  }
  const paths = new Set<string>();
  for (const path of current.paths ?? []) {
    if (typeof path === "string") paths.add(path);
  }
  for (const thread of threadList) {
    if (typeof thread?.path === "string") paths.add(thread.path);
  }

  for (const draft of drafts) {
    if (!isInlineCommentDraft(draft)) continue;

    if (draft.threadId) {
      const thread = threads.get(draft.threadId);
      if (!thread) {
        missing.push(draft);
      } else if (thread.path !== draft.path) {
        conflicts.push({
          draft,
          reason: "path-changed",
          message: `Thread ${draft.threadId} moved from ${draft.path}:${draft.line} to ${thread.path ?? "unknown"}:${thread.line ?? "unknown"}.`,
        });
      } else if (thread.line !== draft.line) {
        conflicts.push({
          draft,
          reason: "line-changed",
          message: `Thread ${draft.threadId} moved from line ${draft.line} to ${thread.line ?? "unknown"}.`,
        });
      } else {
        restored.push(draft);
      }
    } else if (draft.path) {
      if (!paths.has(draft.path)) {
        missing.push(draft);
      } else if (current.paths) {
        restored.push(draft);
      } else if (threadList.some((thread) => thread?.path === draft.path && thread.line === draft.line)) {
        restored.push(draft);
      } else {
        conflicts.push({
          draft,
          reason: "line-changed",
          message: `Line ${draft.line} in ${draft.path} changed.`,
        });
      }
    } else {
      restored.push(draft);
    }
  }

  return { restored, missing, conflicts };
}
