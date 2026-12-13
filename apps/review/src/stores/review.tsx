import { createContext, createMemo, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";
import {
  reviewSessionId,
  normalizeCommentAnchor,
  buildReviewFileTree,
  reviewDirectoryIds,
  type ReviewComment,
  type ReviewCommentAnchor,
  type ReviewFileDiff,
  type ReviewProvider,
  type ReviewSession,
} from "@quak/review-core";
import type { DiffMode } from "../lib/diff";

export interface ReviewTab {
  id: string;
  status: "loading" | "ready" | "error";
  session?: ReviewSession;
  error?: string;
  selectedPath?: string;
  expanded: Set<string>;
  viewed: Set<string>;
  filter: string;
  mode: DiffMode;
  hideWhitespace: boolean;
  inspector: boolean;
  comments: ReviewComment[];
  selectedLine?: ReviewCommentAnchor;
  commentTarget: ReviewCommentAnchor | null;
  commentBody: string;
  editingCommentId?: string;
  commentError?: string;
}

interface Workspace {
  tabs: ReviewTab[];
  activeId: string | null;
}

export const REVIEW_COMMENTS_STORAGE_KEY = "quak.review.comments.v1";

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

export function createReviewWorkspace(provider: ReviewProvider) {
  const [state, setState] = createStore<Workspace>({ tabs: [], activeId: null });
  const active = createMemo(() => state.tabs.find((tab) => tab.id === state.activeId));
  const selectedFile = createMemo(() => active()?.session?.files.find((file) => file.path === active()?.selectedPath));

  const update = (id: string, patch: Partial<ReviewTab>) => {
    setState("tabs", (tab) => tab.id === id, (tab) => ({ ...tab, ...patch }));
  };
  const updateActive = (patch: Partial<ReviewTab>) => {
    if (state.activeId) update(state.activeId, patch);
  };

  function persistComments(id: string, comments: ReviewComment[]) {
    try {
      const stored = JSON.parse(localStorage.getItem(REVIEW_COMMENTS_STORAGE_KEY) ?? "{}");
      const drafts = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
      localStorage.setItem(REVIEW_COMMENTS_STORAGE_KEY, JSON.stringify({ ...drafts, [id]: comments }));
      update(id, { commentError: undefined });
    } catch {
      update(id, { commentError: "Comments are in memory, but this device could not save them." });
    }
  }

  function cancelComment() {
    updateActive({ commentTarget: null, commentBody: "", editingCommentId: undefined });
  }

  async function openGithub(repo: string, pullRequest: number) {
    const source = { kind: "github", repo, pullRequest } as const;
    const id = reviewSessionId(source);
    const existing = state.tabs.find((tab) => tab.id === id);
    if (existing) {
      setState("activeId", id);
      return;
    }
    setState("tabs", state.tabs.length, {
      id, status: "loading", expanded: new Set<string>(), viewed: new Set<string>(), filter: "",
      mode: "split", hideWhitespace: false, inspector: false,
      comments: readComments(id), commentTarget: null, commentBody: "",
    });
    setState("activeId", id);
    try {
      const session = await provider.load(source);
      update(id, {
        status: "ready", session,
        selectedPath: session.files[0]?.path,
        expanded: new Set(reviewDirectoryIds(buildReviewFileTree(session.files))),
      });
    } catch (error) {
      update(id, { status: "error", error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    state,
    active,
    selectedFile,
    openGithub,
    close(id: string) {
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
      throw new Error("Local and agent review providers are not connected yet");
    },
    selectFile(path: string) { updateActive({ selectedPath: path, selectedLine: undefined, commentTarget: null, commentBody: "", editingCommentId: undefined }); },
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
      updateActive({ selectedLine: anchor, commentTarget: normalizeCommentAnchor(anchor), commentBody: "", editingCommentId: undefined, commentError: undefined });
    },
    cancelComment,
    saveComment() {
      const tab = active();
      const target = tab?.commentTarget;
      const body = tab?.commentBody.trim();
      if (!tab || !target || !body) return;
      const comments = tab.editingCommentId
        ? tab.comments.map((comment) => comment.id === tab.editingCommentId ? { ...comment, body } : comment)
        : [...tab.comments, {
            ...normalizeCommentAnchor(target), id: crypto.randomUUID(), body, state: "pending" as const, createdAt: new Date().toISOString(),
          }];
      updateActive({ comments, commentTarget: null, commentBody: "", editingCommentId: undefined });
      persistComments(tab.id, comments);
    },
    editComment(id: string) {
      const comment = active()?.comments.find((item) => item.id === id);
      if (!comment) return;
      const { path, side, line, startLine, startSide } = comment;
      updateActive({ selectedLine: { path, side, line, startLine, startSide }, commentTarget: { path, side, line, startLine, startSide }, commentBody: comment.body, editingCommentId: id });
    },
    deleteComment(id: string) {
      const tab = active();
      if (!tab) return;
      const comments = tab.comments.filter((comment) => comment.id !== id);
      updateActive({ comments, ...(tab.editingCommentId === id ? { commentTarget: null, commentBody: "", editingCommentId: undefined } : {}) });
      persistComments(tab.id, comments);
    },
    setFilter(filter: string) { updateActive({ filter }); },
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
    loadDiff(): Promise<ReviewFileDiff | undefined> {
      const tab = active();
      const file = selectedFile();
      if (!tab?.session || !file) return Promise.resolve(undefined);
      return provider.loadFileDiff(tab.session, file);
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
