import { createContext, createEffect, createMemo, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";
import {
  reviewSessionId,
  normalizeCommentAnchor,
  buildCommentReplyTree,
  buildReviewFileTree,
  reviewDirectoryIds,
  type ReviewComment,
  type ReviewCommentAnchor,
  type ReviewFileDiff,
  type ReviewEvent,
  type ReviewProvider,
  type ReviewSession,
  type ReviewSource,
  type ReviewThread,
} from "@quak/review-core";
import type { DiffMode } from "../lib/diff";
import { remapPendingComments, remapReviewAnchor } from "../lib/remapComments";

export interface ReviewTab {
  id: string;
  source?: ReviewSource;
  status: "loading" | "ready" | "error";
  session?: ReviewSession;
  threads: ReviewThread[];
  error?: string;
  selectedPath?: string;
  expanded: Set<string>;
  viewed: Set<string>;
  filter: string;
  flatFiles?: boolean;
  mode: DiffMode;
  hideWhitespace: boolean;
  inspector: boolean;
  comments: ReviewComment[];
  selectedLine?: ReviewCommentAnchor;
  commentTarget: ReviewCommentAnchor | null;
  commentBody: string;
  editingCommentId?: string;
  commentError?: string;
  replyingThreadId?: string;
  replyBody: string;
  replyError?: string;
  replySaving: boolean;
  commentSaving: boolean;
  submitting: boolean;
  refreshing?: boolean;
  refreshError?: string;
  fileRevision?: number;
  patches?: Record<string, string | undefined>;
  diffRequest?: number;
  draftsHydrated?: boolean;
  submissionError?: string;
  lastSubmissionUrl?: string;
}

interface Workspace {
  tabs: ReviewTab[];
  activeId: string | null;
  fileSidebarWidth: number;
}

export const DEFAULT_FILE_SIDEBAR_WIDTH = 340;
export const MIN_FILE_SIDEBAR_WIDTH = 200;
export const MAX_FILE_SIDEBAR_WIDTH = 560;
function normalizeFileSidebarWidth(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(MIN_FILE_SIDEBAR_WIDTH, Math.min(MAX_FILE_SIDEBAR_WIDTH, Math.round(value)))
    : DEFAULT_FILE_SIDEBAR_WIDTH;
}

export const REVIEW_COMMENTS_STORAGE_KEY = "quak.review.comments.v1";
export const REVIEW_WORKSPACE_STORAGE_KEY = "quak.review.workspace.v1";
export const REVIEW_DRAFTS_STORAGE_KEY = "quak.review.drafts.v1";
export const REVIEW_REPLY_DRAFTS_STORAGE_KEY = "quak.review.reply-drafts.v1";

function replyDraftKey(reviewId: string, threadId: string) { return `${reviewId}:${threadId}`; }
function readReplyDraft(reviewId: string, threadId: string): string {
  try {
    const drafts = JSON.parse(localStorage.getItem(REVIEW_REPLY_DRAFTS_STORAGE_KEY) ?? "{}");
    const body = drafts[replyDraftKey(reviewId, threadId)];
    return typeof body === "string" ? body : "";
  } catch { return ""; }
}
function persistReplyDraft(reviewId: string, threadId: string, body: string) {
  try {
    const drafts = JSON.parse(localStorage.getItem(REVIEW_REPLY_DRAFTS_STORAGE_KEY) ?? "{}");
    drafts[replyDraftKey(reviewId, threadId)] = body;
    localStorage.setItem(REVIEW_REPLY_DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
  } catch { /* Reply remains in memory. */ }
}
function clearReplyDraft(reviewId: string, threadId: string) {
  try {
    const drafts = JSON.parse(localStorage.getItem(REVIEW_REPLY_DRAFTS_STORAGE_KEY) ?? "{}");
    delete drafts[replyDraftKey(reviewId, threadId)];
    if (Object.keys(drafts).length) localStorage.setItem(REVIEW_REPLY_DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
    else localStorage.removeItem(REVIEW_REPLY_DRAFTS_STORAGE_KEY);
  } catch { /* Reply is already closed. */ }
}

interface PersistedWorkspace {
  version: 1;
  activeId: string | null;
  fileSidebarWidth?: number;
  tabs: Array<Pick<ReviewTab, "source" | "selectedPath" | "flatFiles" | "mode" | "hideWhitespace" | "inspector" | "replyingThreadId"> & { expanded: string[]; viewed: string[] }>;
}

interface ReviewDraft {
  version: 1;
  target: ReviewCommentAnchor;
  body: string;
  editingCommentId?: string;
  kind: "pending" | "submitted";
}

function readDrafts(): Record<string, ReviewDraft> {
  try {
    const stored = JSON.parse(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY) ?? "{}");
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
}

function readDraft(id: string, session: ReviewSession): Partial<ReviewTab> | undefined {
  const draft = readDrafts()[id];
  if (!draft || typeof draft.body !== "string" || (draft.kind !== "pending" && draft.kind !== "submitted")) return undefined;
  if (draft.kind === "submitted" && (!draft.editingCommentId || !session.comments.some((comment) => comment.id === draft.editingCommentId && comment.state !== "pending"))) return undefined;
  try {
    return {
      commentTarget: normalizeCommentAnchor(draft.target),
      commentBody: draft.body,
      editingCommentId: draft.editingCommentId,
      commentError: undefined,
    };
  } catch {
    return undefined;
  }
}

function clearStoredDraft(id: string) {
  try {
    const drafts = readDrafts();
    if (!(id in drafts)) return;
    delete drafts[id];
    if (Object.keys(drafts).length) localStorage.setItem(REVIEW_DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
    else localStorage.removeItem(REVIEW_DRAFTS_STORAGE_KEY);
  } catch { /* The visible editor is already closed. */ }
}

function draftSignature(tab: ReviewTab | undefined): string {
  if (!tab?.commentTarget || tab.commentBody === undefined) return "";
  return JSON.stringify({ target: tab.commentTarget, body: tab.commentBody, editingCommentId: tab.editingCommentId });
}

function readWorkspace(): PersistedWorkspace | null {
  try {
    const value = JSON.parse(localStorage.getItem(REVIEW_WORKSPACE_STORAGE_KEY) ?? "null") as PersistedWorkspace | null;
    return value?.version === 1 && Array.isArray(value.tabs) ? value : null;
  } catch { return null; }
}

function isPendingComment(value: unknown): value is ReviewComment {
  if (!value || typeof value !== "object") return false;
  const comment = value as ReviewComment;
  return typeof comment.id === "string" && typeof comment.body === "string" &&
    typeof comment.path === "string" && Number.isInteger(comment.line) && comment.line > 0 &&
    (comment.side === "LEFT" || comment.side === "RIGHT") && comment.state === "pending" &&
    (comment.startLine === undefined || (Number.isInteger(comment.startLine) && comment.startLine > 0)) &&
    (comment.startSide === undefined || comment.startSide === "LEFT" || comment.startSide === "RIGHT");
}

function readComments(reviewId: string): ReviewComment[] {
  try {
    const stored = JSON.parse(localStorage.getItem(REVIEW_COMMENTS_STORAGE_KEY) ?? "{}");
    const comments = stored?.[reviewId];
    return Array.isArray(comments) ? comments.filter(isPendingComment) : [];
  } catch {
    return [];
  }
}

export function canManageReviewComment(tab: ReviewTab | undefined, comment: ReviewComment): boolean {
  return comment.state === "pending" || ((comment.state === "submitted" || comment.state === "outdated") &&
    Boolean(comment.author) && comment.author === tab?.session?.viewer);
}

export function createReviewWorkspace(provider: ReviewProvider) {
  const [state, setState] = createStore<Workspace>({ tabs: [], activeId: null, fileSidebarWidth: normalizeFileSidebarWidth(readWorkspace()?.fileSidebarWidth) });
  const active = createMemo(() => state.tabs.find((tab) => tab.id === state.activeId));
  const selectedFile = createMemo(() => active()?.session?.files.find((file) => file.path === active()?.selectedPath));
  const commentTrees = createMemo(() => {
    const tab = active();
    const submitted = tab?.threads.length ? tab.threads.flatMap((thread) => thread.comments) : (tab?.session?.comments ?? []);
    return buildCommentReplyTree([...submitted, ...(tab?.comments ?? [])]);
  });

  const update = (id: string, patch: Partial<ReviewTab>) => {
    setState("tabs", (tab) => tab.id === id, (tab) => ({ ...tab, ...patch }));
  };
  const updateActive = (patch: Partial<ReviewTab>) => {
    if (state.activeId) update(state.activeId, patch);
  };

  let persistenceReady = false;
  let nextDiffRequest = 0;
  const sourceVersions = new Map<string, number>();
  const nextSourceVersion = (id: string) => {
    const version = (sourceVersions.get(id) ?? 0) + 1;
    sourceVersions.set(id, version);
    return version;
  };
  let saveScheduled = false;
  let pendingWorkspace: PersistedWorkspace | null = null;
  createEffect(() => {
    const workspace: PersistedWorkspace = {
      version: 1, activeId: state.activeId, fileSidebarWidth: state.fileSidebarWidth,
      tabs: state.tabs.filter((tab) => tab.source).map((tab) => ({
        source: tab.source!, selectedPath: tab.selectedPath, flatFiles: tab.flatFiles,
        expanded: [...tab.expanded], viewed: [...tab.viewed],
        mode: tab.mode, hideWhitespace: tab.hideWhitespace, inspector: tab.inspector, replyingThreadId: tab.replyingThreadId,
      })),
    };
    if (!persistenceReady) { persistenceReady = true; return; }
    pendingWorkspace = workspace;
    if (saveScheduled) return;
    saveScheduled = true;
    queueMicrotask(() => {
      saveScheduled = false;
      const latest = pendingWorkspace;
      pendingWorkspace = null;
      if (!latest) return;
      try {
        localStorage.setItem(REVIEW_WORKSPACE_STORAGE_KEY, JSON.stringify(latest));
      } catch { /* Storage can be disabled. */ }
    });
  });

  createEffect(() => {
    const tab = active();
    const signature = draftSignature(tab);
    if (!persistenceReady || !tab?.source || !tab.draftsHydrated) return;
    const id = tab.id;
    const target = tab.commentTarget ? normalizeCommentAnchor(tab.commentTarget) : null;
    const body = tab.commentBody;
    const editingCommentId = tab.editingCommentId;
    queueMicrotask(() => {
      const current = state.tabs.find((item) => item.id === id);
      if (!current || draftSignature(current) !== signature) return;
      const drafts = readDrafts();
      if (!signature) delete drafts[id];
      else if (target && body !== undefined) {
        drafts[id] = {
          version: 1, target, body, editingCommentId,
          kind: editingCommentId && tab.session?.comments.some((comment) => comment.id === editingCommentId) ? "submitted" : "pending",
        };
      }
      try {
        if (Object.keys(drafts).length) localStorage.setItem(REVIEW_DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
        else localStorage.removeItem(REVIEW_DRAFTS_STORAGE_KEY);
      } catch {
        update(id, { commentError: "This device could not save the in-progress comment." });
      }
    });
  });

  function persistComments(id: string, comments: ReviewComment[]) {
    try {
      const stored = JSON.parse(localStorage.getItem(REVIEW_COMMENTS_STORAGE_KEY) ?? "{}");
      const drafts = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
      localStorage.setItem(REVIEW_COMMENTS_STORAGE_KEY, JSON.stringify({ ...drafts, [id]: comments }));
      update(id, { commentError: undefined });
      return true;
    } catch {
      update(id, { commentError: "Comments are in memory, but this device could not save them." });
      return false;
    }
  }

  async function updateSubmittedComment(tab: ReviewTab, id: string, body: string): Promise<boolean> {
    const comment = tab.session?.comments.find((item) => item.id === id);
    if (!comment || !canManageReviewComment(tab, comment) || !provider.updateComment) {
      update(tab.id, { commentError: "You can edit only your own submitted comments." });
      return false;
    }
    update(tab.id, { commentSaving: true, commentError: undefined });
    try {
      await provider.updateComment(tab.session!, id, body);
      const session = { ...tab.session!, comments: tab.session!.comments.map((item) => item.id === id ? { ...item, body } : item) };
      update(tab.id, { session, commentTarget: null, commentBody: "", editingCommentId: undefined, commentSaving: false });
      clearStoredDraft(tab.id);
      return true;
    } catch (error) {
      update(tab.id, { commentSaving: false, commentError: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  function cancelComment() {
    const id = state.activeId;
    updateActive({ commentTarget: null, commentBody: "", editingCommentId: undefined });
    if (id) clearStoredDraft(id);
  }

  async function openSource(source: ReviewSource) {
    const id = reviewSessionId(source);
    const existing = state.tabs.find((tab) => tab.id === id);
    if (existing && existing.status !== "error") {
      if (source.kind === "agent" && source.title?.trim() && existing.status === "ready") {
        const title = source.title.trim();
        update(id, { source, session: existing.session ? { ...existing.session, source, title } : undefined });
      }
      setState("activeId", id);
      return;
    }
    if (existing) setState("tabs", (tabs) => tabs.filter((tab) => tab.id !== id));
    setState("tabs", state.tabs.length, {
      id, source, status: "loading", expanded: new Set<string>(), viewed: new Set<string>(), filter: "", flatFiles: false,
      threads: [], replyBody: "", replySaving: false,
      mode: "split", hideWhitespace: false, inspector: false,
      comments: readComments(id), commentTarget: null, commentBody: "", commentSaving: false, submitting: false,
    });
    setState("activeId", id);
    await loadSource(id, source, nextSourceVersion(id));
  }

  async function loadSource(id: string, source: ReviewSource, version: number) {
    try {
      const session = await provider.load(source);
      if (sourceVersions.get(id) !== version) return;
      setSession(id, session);
    } catch (error) {
      if (sourceVersions.get(id) === version) update(id, { status: "error", error: error instanceof Error ? error.message : String(error) });
    }
  }

  async function openGithub(repo: string, pullRequest: number) {
    return openSource({ kind: "github", repo, pullRequest });
  }

  async function openAgent(reviewId: string, origin?: string, title?: string) {
    return openSource({ kind: "agent", reviewId, ...(origin ? { origin } : {}), ...(title?.trim() ? { title: title.trim() } : {}) });
  }

  function sessionRevision(session: ReviewSession): number {
    let hash = 2166136261;
    const revision = JSON.stringify(session);
    for (let index = 0; index < revision.length; index += 1) {
      hash ^= revision.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash;
  }

  function setSession(id: string, session: ReviewSession) {
    const tab = state.tabs.find((item) => item.id === id);
    if (!tab) return;
    const selectedPath = tab.selectedPath && session.files.some((file) => file.path === tab.selectedPath)
      ? tab.selectedPath : session.files[0]?.path;
    const viewed = new Set([...tab.viewed].filter((path) => session.files.some((file) => file.path === path)));
    const expanded = new Set([...tab.expanded].filter((path) => session.files.some((file) => file.path === path || file.path.startsWith(`${path}/`))));
    for (const directory of reviewDirectoryIds(buildReviewFileTree(session.files))) expanded.add(directory);
    const draft = tab.draftsHydrated ? undefined : readDraft(id, session);
    const editor = tab.draftsHydrated ? {} : {
      commentTarget: draft?.commentTarget ?? null,
      commentBody: draft?.commentBody ?? "",
      editingCommentId: draft?.editingCommentId,
      commentError: draft?.commentError,
    };
    const hasReplyThread = !!tab.replyingThreadId && !!session.threads?.some((thread) => thread.id === tab.replyingThreadId);
    const replyBody = hasReplyThread ? readReplyDraft(id, tab.replyingThreadId!) : "";
    const replyingThreadId = hasReplyThread ? tab.replyingThreadId : undefined;
    update(id, { status: "ready", session, threads: session.threads ?? [], selectedPath, viewed, expanded, fileRevision: sessionRevision(session), error: undefined, draftsHydrated: true, replyingThreadId, replyBody, ...editor });
  }

  async function refreshActive(): Promise<boolean> {
    const tab = active();
    if (!tab?.session || tab.refreshing) return false;
    update(tab.id, { refreshing: true, refreshError: undefined });
    const version = nextSourceVersion(tab.id);
    try {
      const session = await provider.refresh(tab.session);
      const revision = sessionRevision(session);
      let current = state.tabs.find((item) => item.id === tab.id);
      if (!current || sourceVersions.get(tab.id) !== version) return false;
      if (current.fileRevision !== revision) {
        const oldFiles = current.session!.files.map((file) => ({ ...file, patch: current!.patches?.[file.path] ?? file.patch }));
        const files = [...session.files];
        const patches: Record<string, string | undefined> = {};
        const paths = new Set(current.comments.filter((comment) => comment.state === "pending").map((comment) => comment.path));
        if (current.commentTarget) paths.add(current.commentTarget.path);
        for (const path of paths) {
          const index = files.findIndex((file) => file.path === path || file.oldPath === path);
          if (index < 0) continue;
          const loaded = await provider.loadFileDiff(session, files[index]);
          if (loaded) {
            files[index] = { ...files[index], patch: loaded.patch };
            patches[files[index].path] = loaded.patch;
          }
        }
        current = state.tabs.find((item) => item.id === tab.id);
        if (!current || sourceVersions.get(tab.id) !== version) return false;
        const nextSession = { ...session, files };
        const comments = remapPendingComments(current.comments, oldFiles, files);
        const selectedLine = current.selectedLine ? remapReviewAnchor(current.selectedLine, oldFiles, files) : undefined;
        const commentTarget = current.commentTarget ? remapReviewAnchor(current.commentTarget, oldFiles, files) : null;
        setSession(tab.id, nextSession);
        persistComments(tab.id, comments);
        update(tab.id, {
          comments, patches, selectedLine, commentTarget,
          commentError: commentTarget?.stale ? commentTarget.staleReason : current.commentError,
        });
      }
      update(tab.id, { refreshing: false });
      return true;
    } catch (error) {
      if (sourceVersions.get(tab.id) === version) update(tab.id, { refreshing: false, refreshError: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  return {
    restore() {
      const workspace = readWorkspace();
      if (!workspace) return;
      for (const saved of workspace.tabs) {
        if (!saved.source) continue;
        const id = reviewSessionId(saved.source);
        setState("tabs", (tabs) => [...tabs, {
          id, source: saved.source, status: "loading", expanded: new Set(saved.expanded),
          threads: [], replyBody: "", replySaving: false,
          viewed: new Set(saved.viewed), filter: "", mode: saved.mode, hideWhitespace: saved.hideWhitespace,
          inspector: saved.inspector, selectedPath: saved.selectedPath, flatFiles: saved.flatFiles ?? false, replyingThreadId: saved.replyingThreadId,
          comments: readComments(id), commentTarget: null,
          commentBody: "", editingCommentId: undefined,
          commentError: undefined, commentSaving: false, submitting: false,
        }]);
      }
      setState("activeId", workspace.activeId);
      for (const tab of workspace.tabs) if (tab.source) void loadSource(reviewSessionId(tab.source), tab.source, nextSourceVersion(reviewSessionId(tab.source)));
    },
    state,
    active,
    commentTrees,
    selectedFile,
    openGithub,
    openAgent,
    refreshActive,
    close(id: string) {
      nextSourceVersion(id);
      const index = state.tabs.findIndex((tab) => tab.id === id);
      setState("tabs", (tabs) => tabs.filter((tab) => tab.id !== id));
      if (state.activeId === id) setState("activeId", state.tabs[index]?.id ?? state.tabs[index - 1]?.id ?? null);
    },
    activate(id: string) { setState("activeId", id); },
    openDeepLink(raw: string) {
      const url = new URL(raw);
      if (url.protocol !== "quak:" || url.host !== "review" || url.pathname !== "/open") throw new Error("Unsupported review deep link");
      const source = url.searchParams.get("source");
      if (source === "github") {
        const repo = url.searchParams.get("repo") ?? "";
        const pullRequest = Number(url.searchParams.get("pr") ?? "0");
        if (!/^[^/]+\/[^/]+$/.test(repo) || !Number.isInteger(pullRequest) || pullRequest <= 0) throw new Error("Invalid GitHub review link");
        return openGithub(repo, pullRequest);
      }
      if (source === "agent") {
      const reviewId = url.searchParams.get("review")?.trim() ?? "";
      const origin = url.searchParams.get("origin")?.trim() || undefined;
      const title = url.searchParams.get("title")?.trim() || undefined;
      if (!reviewId) throw new Error("Invalid agent review link");
      return openAgent(reviewId, origin, title);
    }
    throw new Error("Unsupported review source");
    },
    selectFile(path: string) { updateActive({ selectedPath: path, selectedLine: undefined, commentTarget: null, commentBody: "", editingCommentId: undefined }); },
    startReply(threadId: string) {
      const thread = active()?.threads.find((item) => item.id === threadId);
      if (!thread?.comments.length) return;
      updateActive({ replyingThreadId: threadId, replyBody: readReplyDraft(active()!.id, threadId), replyError: undefined });
    },
    cancelReply() {
      const tab = active();
      if (tab?.replyingThreadId) clearReplyDraft(tab.id, tab.replyingThreadId);
      updateActive({ replyingThreadId: undefined, replyBody: "", replyError: undefined });
    },
    setReplyBody(replyBody: string) {
      const tab = active();
      updateActive({ replyBody });
      if (tab?.replyingThreadId) persistReplyDraft(tab.id, tab.replyingThreadId, replyBody);
    },
    async replyToThread(threadId = active()?.replyingThreadId) {
      const tab = active();
      const body = tab?.replyBody.trim();
      const session = tab?.session;
      const thread = tab?.threads.find((item) => item.id === threadId);
    const version = tab ? sourceVersions.get(tab.id) : undefined;
      if (!tab || !session || !thread || !body || tab.replySaving) return false;
      if (!provider.replyToThread) {
        updateActive({ replyError: "This review provider does not support replies." });
        return false;
      }
      updateActive({ replySaving: true, replyError: undefined });
      try {
        const updated = await provider.replyToThread(session, thread.id, body);
        const current = state.tabs.find((item) => item.id === tab.id);
        if (!current || sourceVersions.get(tab.id) !== version) return false;
        updateActive({
          threads: current.threads.map((item) => item.id === updated.id ? updated : item),
          replyingThreadId: undefined, replyBody: "", replySaving: false, replyError: undefined,
        });
        clearReplyDraft(tab.id, thread.id);
        return true;
      } catch (error) {
        updateActive({ replySaving: false, replyError: error instanceof Error ? error.message : String(error) });
        return false;
      }
    },
    selectLine(selectedLine: ReviewCommentAnchor, extend = false) {
      const current = active()?.selectedLine;
      const range = extend && current && current.path === selectedLine.path && current.side === selectedLine.side
        ? { ...selectedLine, startLine: current.startLine ?? current.line, startSide: current.startSide ?? current.side }
        : selectedLine;
      const tab = active();
      updateActive({
        selectedLine: range,
        ...(tab?.commentTarget && !tab.editingCommentId ? { commentTarget: normalizeCommentAnchor(range) } : {}),
      });
    },
    clearLineSelection() { updateActive({ selectedLine: undefined }); },
    setCommentBody(commentBody: string) { updateActive({ commentBody }); },
    startComment(anchor = active()?.selectedLine) {
      if (!anchor) return;
      if (anchor.stale) {
        updateActive({ selectedLine: anchor, commentError: anchor.staleReason ?? "Select a current diff line before commenting." });
        return;
      }
      updateActive({ selectedLine: anchor, commentTarget: normalizeCommentAnchor(anchor), commentBody: "", editingCommentId: undefined, commentError: undefined });
    },
    cancelComment,
    saveComment() {
      const tab = active();
      const target = tab?.commentTarget;
      const body = tab?.commentBody.trim();
      if (!tab || !target || !body) return false;
      if (target.stale) {
        update(tab.id, { commentError: target.staleReason ?? "Review this comment's updated line before saving." });
        return false;
      }
      const editingSubmitted = tab.editingCommentId && tab.session?.comments.some((comment) => comment.id === tab.editingCommentId);
      if (editingSubmitted) return updateSubmittedComment(tab, tab.editingCommentId!, body);
      const comments = tab.editingCommentId
        ? tab.comments.map((comment) => comment.id === tab.editingCommentId ? { ...comment, body } : comment)
        : [...tab.comments, {
            ...normalizeCommentAnchor(target), id: crypto.randomUUID(), body, state: "pending" as const, createdAt: new Date().toISOString(),
          }];
      updateActive({ comments, commentTarget: null, commentBody: "", editingCommentId: undefined, commentError: undefined });
      persistComments(tab.id, comments);
      clearStoredDraft(tab.id);
      return true;
    },
    editComment(id: string) {
      const tab = active();
      const comment = [...(tab?.session?.comments ?? []), ...(tab?.comments ?? [])].find((item) => item.id === id);
      if (!tab || !comment || !canManageReviewComment(tab, comment)) return;
      if (comment.stale) {
        update(tab.id, { commentError: comment.staleReason ?? "Recreate this comment on the current diff." });
        return;
      }
      const { path, side, line, startLine, startSide } = comment;
      updateActive({ selectedLine: { path, side, line, startLine, startSide }, commentTarget: { path, side, line, startLine, startSide }, commentBody: comment.body, editingCommentId: id, commentError: undefined });
    },
    deleteComment(id: string) {
      const tab = active();
      if (!tab) return;
      const target = tab.comments.find((comment) => comment.id === id);
      if (!target || target.state !== "pending") return;
      const comments = tab.comments.filter((comment) => comment.id !== id);
      updateActive({ comments, ...(tab.editingCommentId === id ? { commentTarget: null, commentBody: "", editingCommentId: undefined } : {}) });
      persistComments(tab.id, comments);
    },
    async deleteSubmittedComment(id: string): Promise<boolean> {
      const tab = active();
      const comment = tab?.session?.comments.find((item) => item.id === id);
      if (!tab?.session || !comment || !canManageReviewComment(tab, comment) || !provider.deleteComment) {
        updateActive({ commentError: "You can delete only your own submitted comments." });
        return false;
      }
      update(tab.id, { commentSaving: true, commentError: undefined });
      try {
        await provider.deleteComment(tab.session, id);
        const session = { ...tab.session, comments: tab.session.comments.filter((item) => item.id !== id) };
        update(tab.id, {
          session, commentSaving: false,
          ...(tab.editingCommentId === id ? { commentTarget: null, commentBody: "", editingCommentId: undefined } : {}),
        });
        return true;
      } catch (error) {
        update(tab.id, { commentSaving: false, commentError: error instanceof Error ? error.message : String(error) });
        return false;
      }
    },
    setFilter(filter: string) { updateActive({ filter }); },
    setFileSidebarWidth(width: number) { setState("fileSidebarWidth", normalizeFileSidebarWidth(width)); },
    setFlatFiles(flatFiles: boolean) { updateActive({ flatFiles }); },
    setExpanded(expanded: Set<string>) { updateActive({ expanded }); },
    setMode(mode: DiffMode) { updateActive({ mode }); },
    toggleWhitespace() { if (active()) updateActive({ hideWhitespace: !active()!.hideWhitespace }); },
    toggleInspector() { if (active()) updateActive({ inspector: !active()!.inspector }); },
    toggleViewed(path = active()?.selectedPath) {
      const tab = active();
      if (!tab || !path) return;
      const viewed = new Set(tab.viewed);
      if (viewed.has(path)) viewed.delete(path); else viewed.add(path);
      updateActive({ viewed });
    },
    async submitReview(body: string, event: ReviewEvent): Promise<boolean> {
      const tab = active();
      if (!tab?.session || tab.submitting) return false;
      const staleCount = tab.comments.filter((comment) => comment.stale).length;
      if (staleCount) {
        update(tab.id, { submissionError: `${staleCount} pending comment${staleCount === 1 ? "" : "s"} need${staleCount === 1 ? "s" : ""} an updated line. Delete and recreate ${staleCount === 1 ? "it" : "them"} on the current diff.` });
        return false;
      }
      const summary = body.trim();
      if (event === "comment" && !summary && tab.comments.length === 0) {
        update(tab.id, { submissionError: "Add a review summary or at least one pending comment." });
        return false;
      }
      if (event === "request-changes" && !summary) {
        update(tab.id, { submissionError: "Add a review summary when requesting changes." });
        return false;
      }
      update(tab.id, { submitting: true, submissionError: undefined });
      try {
        const result = await provider.submit(tab.session, { body: summary, event, comments: tab.comments });
        let session = tab.session;
        let warning: string | undefined;
        try {
          session = await provider.refresh(tab.session);
        } catch {
          warning = "Review submitted, but the pull request could not be refreshed.";
        }
        const persisted = persistComments(tab.id, []);
        update(tab.id, {
          comments: persisted ? [] : tab.comments,
          session,
          submitting: false,
          lastSubmissionUrl: result.url,
          submissionError: persisted ? warning : "Review submitted, but local drafts could not be cleared. Do not submit them again.",
        });
        return true;
      } catch (error) {
        update(tab.id, {
          submitting: false,
          submissionError: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },
    async loadDiff(): Promise<ReviewFileDiff | undefined> {
      const tab = active();
      const file = selectedFile();
      if (!tab?.session || !file) return Promise.resolve(undefined);
      const request = ++nextDiffRequest;
    updateActive({ diffRequest: request });
    const result = await provider.loadFileDiff(tab.session, file);
    const current = state.tabs.find((item) => item.id === tab.id);
    if (current?.diffRequest !== request || current.selectedPath !== file.path) {
      throw new DOMException("Diff request superseded by a newer file selection", "AbortError");
    }
    update(tab.id, { patches: { ...current.patches, [file.path]: result.patch } });
    return result;
    },
  };
}

type ReviewWorkspace = ReturnType<typeof createReviewWorkspace>;
const Context = createContext<ReviewWorkspace>();

export function ReviewWorkspaceProvider(props: { provider: ReviewProvider; children: JSX.Element }) {
  return <Context.Provider value={createReviewWorkspace(props.provider)}>{props.children}</Context.Provider>;
}

export function useReviewWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error("ReviewWorkspaceProvider is missing");
  return value;
}
